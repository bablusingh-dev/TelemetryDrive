import { useState, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { DeviceMotion } from 'expo-sensors';
import * as Location from 'expo-location';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useSQLiteContext } from 'expo-sqlite';
import { SensorProcessor } from '../services/sensorProcessor';
import { saveDrive } from '../services/database';

// Score penalty configurations
export const PENALTIES = {
  'Harsh Brake': 5,
  'Harsh Acceleration': 5,
  'Sharp Turn': 3,
  'Aggressive Steering': 3,
  'Excessive Device Movement': 2,
  'Phone Handling': 10
};

// Haversine formula to compute distance in km between coordinates
function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c; // Distance in km
}

export function useDrivingSession() {
  const db = useSQLiteContext();
  
  // Driving session state
  const [isDriving, setIsDriving] = useState(false);
  const [isCalibrating, setIsCalibrating] = useState(false);
  
  // Real-time telemetry metrics
  const [score, setScore] = useState(100);
  const [duration, setDuration] = useState(0);
  const [distance, setDistance] = useState(0);
  const [currentSpeed, setCurrentSpeed] = useState(0);
  const [maxSpeed, setMaxSpeed] = useState(0);
  const [events, setEvents] = useState([]);
  const [routeCoords, setRouteCoords] = useState([]);
  
  // Micro-telemetry for graphs (ref-based for fast processing, state-based for UI)
  const [liveTelemetry, setLiveTelemetry] = useState({
    aLong: 0,
    aLat: 0,
    aVert: 0,
    yawRate: 0
  });

  // Latest event details to show real-time alerts
  const [activeAlert, setActiveAlert] = useState(null);

  // References to bypass React render cycle lag in sensor listeners
  const processorRef = useRef(null);
  const timerRef = useRef(null);
  const speedHistoryRef = useRef([]);
  const maxGForceRef = useRef(0);
  const gpsSubscriptionRef = useRef(null);
  const motionSubscriptionRef = useRef(null);
  const lastCoordRef = useRef(null);
  
  // Speed history calculations helper
  const speedHistorySumRef = useRef(0);
  const speedHistoryCountRef = useRef(0);

  // Clean up on hook unmount
  useEffect(() => {
    return () => {
      stopSubscriptions();
    };
  }, []);

  const stopSubscriptions = () => {
    // 1. Clear intervals
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    // 2. Unsubscribe sensors
    if (motionSubscriptionRef.current) {
      motionSubscriptionRef.current.remove();
      motionSubscriptionRef.current = null;
    }

    // 3. Unsubscribe GPS
    if (gpsSubscriptionRef.current) {
      gpsSubscriptionRef.current.remove();
      gpsSubscriptionRef.current = null;
    }

    // 4. Deactivate keep-awake
    deactivateKeepAwake();
  };

  /**
   * Starts a new driving session.
   * @param {string} mountProfile - 'dashboard' or 'flat'
   * @param {string} vehicleProfile - 'sedan', 'suv', 'hatchback', or 'rickshaw'
   */
  const startSession = async (mountProfile = 'dashboard', vehicleProfile = 'sedan') => {
    try {
      // Check location permissions (always required)
      const { status: locationStatus } = await Location.requestForegroundPermissionsAsync();
      if (locationStatus !== 'granted') {
        alert('Location permission is required to track your driving route and speed.');
        return false;
      }

      // Check motion sensor permissions (only iOS needs runtime requests for motion)
      let motionGranted = true;
      if (Platform.OS === 'ios') {
        try {
          const { status: motionStatus } = await DeviceMotion.requestPermissionsAsync();
          motionGranted = (motionStatus === 'granted');
        } catch (e) {
          console.warn('DeviceMotion permission request failed, assuming true on simulators/Android:', e);
        }
      }

      if (!motionGranted) {
        alert('Motion sensors permission is required to analyze driving safety.');
        return false;
      }

      // Verify if DeviceMotion is physically available
      const isMotionAvailable = await DeviceMotion.isAvailableAsync();
      if (!isMotionAvailable) {
        console.warn(
          'DeviceMotion sensor is not available on this device or emulator. ' +
          'Live physics telemetry will be disabled, but you can use the Simulator Panel ' +
          'to fully test event logging, safety scoring, maps, and AI feedback!'
        );
      }

      // 1. Reset states
      setScore(100);
      setDuration(0);
      setDistance(0);
      setCurrentSpeed(0);
      setMaxSpeed(0);
      setEvents([]);
      setRouteCoords([]);
      maxGForceRef.current = 0;
      speedHistoryRef.current = [];
      speedHistorySumRef.current = 0;
      speedHistoryCountRef.current = 0;
      lastCoordRef.current = null;
      setActiveAlert(null);

      // Prevent screen locking
      await activateKeepAwakeAsync();

      // 2. Setup sensor processor
      setIsCalibrating(isMotionAvailable); // Only calibrate if sensors are available
      processorRef.current = new SensorProcessor({
        mountProfile,
        vehicleProfile,
        onEventDetected: (event) => {
          // Deduct points
          let penalty = PENALTIES[event.type] || 0;
          
          // Contextual adjustment for defensive swerving maneuvers on Indian roads
          if (event.type === 'Aggressive Steering' && event.isDefensive) {
            penalty = 1; // minor penalty for defensive obstacle dodging
          }
          
          setScore(prevScore => {
            const nextScore = Math.max(0, prevScore - penalty);
            return nextScore;
          });
          
          // Get current GPS coords if available
          const currentLoc = lastCoordRef.current;
          const eventWithLocation = {
            ...event,
            latitude: currentLoc ? currentLoc.latitude : null,
            longitude: currentLoc ? currentLoc.longitude : null
          };

          // Append to event logs
          setEvents(prev => [eventWithLocation, ...prev]);

          // Flash active alert
          setActiveAlert(eventWithLocation);
          setTimeout(() => {
            setActiveAlert(prev => prev && prev.timestamp === event.timestamp ? null : prev);
          }, 3500);
        }
      });

      if (isMotionAvailable) {
        processorRef.current.startCalibration(mountProfile);
        
        // Wait for calibration duration
        setTimeout(() => {
          setIsCalibrating(false);
        }, processorRef.current.calibrationDuration + 200);

        // 3. Subscribe to Device Motion (50 Hz = 20ms)
        DeviceMotion.setUpdateInterval(20);
        motionSubscriptionRef.current = DeviceMotion.addListener((motionData) => {
          if (!processorRef.current) return;
          
          const gpsActive = lastCoordRef.current !== null;
          const currentSpeedKmh = lastCoordRef.current ? (lastCoordRef.current.speed * 3.6) : 0;
          const telemetry = processorRef.current.processFrame(motionData, currentSpeedKmh, gpsActive);
          
          if (telemetry) {
            setLiveTelemetry(telemetry);
            
            // Record peak G-force magnitude
            const totalG = Math.sqrt(
              Math.pow(telemetry.aLong, 2) + 
              Math.pow(telemetry.aLat, 2)
            );
            if (totalG > maxGForceRef.current) {
              maxGForceRef.current = totalG;
            }
          }
        });
      }

      // 4. Subscribe to GPS updates
      gpsSubscriptionRef.current = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.BestForNavigation,
          timeInterval: 1000, // Update location every 1 second
          distanceInterval: 1 // Or when moved at least 1 meter
        },
        (loc) => {
          const { latitude, longitude, speed, timestamp } = loc.coords;
          
          // Android returns negative speed occasionally on low-signal accuracy
          const validSpeed = speed > 0 ? speed : 0;
          const speedKmh = validSpeed * 3.6;
          
          setCurrentSpeed(speedKmh);
          
          // Calculate max speed
          setMaxSpeed(prev => Math.max(prev, speedKmh));

          // Record speed history for average speed calculation
          speedHistorySumRef.current += speedKmh;
          speedHistoryCountRef.current += 1;

          // Track path and distance
          const newCoord = { latitude, longitude, timestamp, speed: validSpeed };
          
          setRouteCoords(prev => {
            const nextCoords = [...prev, newCoord];
            
            // Calculate distance driven
            if (lastCoordRef.current) {
              const d = calculateDistance(
                lastCoordRef.current.latitude,
                lastCoordRef.current.longitude,
                latitude,
                longitude
              );
              // Avoid GPS drift increments when stationary
              if (speedKmh > 1.5 && d > 0.001) {
                setDistance(prevDist => prevDist + d);
              }
            }
            
            lastCoordRef.current = newCoord;
            return nextCoords;
          });
        }
      );

      // 5. Start Drive Duration Timer
      timerRef.current = setInterval(() => {
        setDuration(prev => prev + 1);
      }, 1000);

      setIsDriving(true);
      return true;
    } catch (e) {
      console.error('Error starting drive session:', e);
      stopSubscriptions();
      setIsDriving(false);
      setIsCalibrating(false);
      return false;
    }
  };

  /**
   * Ends the current driving session and saves it to the SQLite database.
   * @returns {Promise<Object|null>} Summary statistics of the completed drive.
   */
  const endSession = async () => {
    if (!isDriving) return null;

    stopSubscriptions();
    setIsDriving(false);
    setIsCalibrating(false);

    // 1. Calculate final metrics
    const avgSpeed = speedHistoryCountRef.current > 0 
      ? speedHistorySumRef.current / speedHistoryCountRef.current 
      : 0;
    
    // Safety Rating mapping
    let rating = 'Excellent';
    if (score < 70) rating = 'High Risk';
    else if (score < 85) rating = 'Moderate';
    else if (score < 95) rating = 'Good';

    const driveSummary = {
      startTime: Date.now() - duration * 1000,
      endTime: Date.now(),
      score,
      rating,
      distance: parseFloat(distance.toFixed(2)),
      duration,
      avgSpeed: parseFloat(avgSpeed.toFixed(1)),
      maxG: parseFloat(maxGForceRef.current.toFixed(2)),
      routeCoords,
      events
    };

    try {
      // 2. Save to SQLite database
      const dbId = await saveDrive(db, driveSummary);
      driveSummary.id = dbId;
      console.log('Saved session successfully with SQLite ID:', dbId);
    } catch (err) {
      console.error('Error writing driving session to SQLite:', err);
    }

    processorRef.current = null;
    return driveSummary;
  };

  /**
   * Mock Telematics Event manual injector (used for testing and recording demo).
   * @param {string} type - 'Harsh Brake', 'Harsh Acceleration', 'Sharp Turn', etc.
   */
  const triggerMockEvent = (type) => {
    if (!isDriving) return;

    const penalty = PENALTIES[type] || 0;
    const currentLoc = lastCoordRef.current;
    
    // Random descriptions to look natural
    const descriptions = {
      'Harsh Brake': `Mock deceleration detected. -${penalty} pts.`,
      'Harsh Acceleration': `Mock rapid acceleration detected. -${penalty} pts.`,
      'Sharp Turn': `Mock high lateral cornering force. -${penalty} pts.`,
      'Aggressive Steering': `Mock rapid swerve steering oscillation. -${penalty} pts.`,
      'Excessive Device Movement': `Mock high-frequency phone vibration. -${penalty} pts.`,
      'Phone Handling': `Mock phone picked up and rotated. -${penalty} pts.`
    };

    const mockEvent = {
      timestamp: Date.now(),
      type,
      severity: penalty >= 5 ? 'Severe' : 'Moderate',
      gForce: type === 'Phone Handling' ? 0 : parseFloat((0.35 + Math.random() * 0.2).toFixed(2)),
      description: descriptions[type] || 'Mock event detected.',
      latitude: currentLoc ? currentLoc.latitude : null,
      longitude: currentLoc ? currentLoc.longitude : null
    };

    // Apply penalty to state
    setScore(prev => Math.max(0, prev - penalty));

    // Log event
    setEvents(prev => [mockEvent, ...prev]);

    // Trigger alert
    setActiveAlert(mockEvent);
    setTimeout(() => {
      setActiveAlert(prev => prev && prev.timestamp === mockEvent.timestamp ? null : prev);
    }, 3500);
  };

  return {
    isDriving,
    isCalibrating,
    score,
    duration,
    distance,
    currentSpeed,
    maxSpeed,
    events,
    routeCoords,
    liveTelemetry,
    activeAlert,
    startSession,
    endSession,
    triggerMockEvent
  };
}
