/**
 * SensorProcessor
 * Handles mathematical calculations, 3D coordinate frame calibration, 
 * low-pass filtering, and event detection logic.
 */

// Gravity constant in m/s^2
const G = 9.80665;

// Constants for thresholds (converted to m/s^2 where applicable)
export const THRESHOLDS = {
  HARSH_BRAKE: -0.32 * G,          // -3.14 m/s^2 (negative forward acceleration)
  HARSH_ACCEL: 0.26 * G,           // 2.55 m/s^2 (positive forward acceleration)
  SHARP_TURN_ACCEL: 0.30 * G,      // 2.94 m/s^2 (lateral acceleration magnitude)
  SHARP_TURN_YAW: 0.40,            // 0.40 rad/s (approx 23 deg/s rotation around gravity axis)
  SWERVE_JERK: 6.0,                // 6.0 m/s^3 rate of change in lateral acceleration
  SWERVE_YAW_ACCEL: 1.0,           // 1.0 rad/s^2 rate of change in yaw rate
  EXCESSIVE_MOVE_VAR: 25.0,        // 25.0 (m/s^2)^2 variance of linear acceleration magnitude (increased from 12.0 for Indian roads)
  PHONE_ROTATION: 0.7,             // 0.7 rad/s angular velocity (approx 40 deg/s)
  PHONE_ORIENTATION_DELTA: 0.22,   // 0.22 rad change in tilt angles (approx 12.6 deg)
};

export class SensorProcessor {
  constructor(options = {}) {
    this.mountProfile = options.mountProfile || 'dashboard'; // 'dashboard' or 'flat'
    this.vehicleProfile = options.vehicleProfile || 'sedan';   // 'sedan', 'suv', 'hatchback', 'rickshaw'
    this.onEventDetected = options.onEventDetected || (() => {});
    
    // Dynamic thresholds based on vehicle profile
    this.thresholds = { ...THRESHOLDS };
    
    // Base vertical shock suppression threshold (gravity-removed)
    this.verticalShockThreshold = 0.45 * G;
    
    // Adjust thresholds based on vehicle class
    if (this.vehicleProfile === 'suv') {
      // SUVs experience more body roll. Increase lateral G & swerve thresholds.
      this.thresholds.SHARP_TURN_ACCEL = 0.38 * G;
      this.thresholds.SWERVE_JERK = 8.0;
    } else if (this.vehicleProfile === 'hatchback') {
      // Hatchbacks have stiffer suspensions. Increase vertical shock tolerance.
      this.verticalShockThreshold = 0.55 * G;
    } else if (this.vehicleProfile === 'rickshaw') {
      // Autos/2-wheelers tilt, vibrate heavily, and drive on uneven surfaces.
      this.verticalShockThreshold = 0.60 * G;
      this.thresholds.EXCESSIVE_MOVE_VAR = 35.0; // Extra vibration tolerance
      this.thresholds.SHARP_TURN_ACCEL = 0.45 * G;
      this.thresholds.SWERVE_JERK = 10.0;
    }

    // Vector calibration state
    this.isCalibrated = false;
    this.gravityVec = { x: 0, y: 0, z: -G }; // Downward vector
    this.vDown = { x: 0, y: 0, z: -1 };      // Normalized gravity
    this.vFwd = { x: 0, y: 1, z: 0 };        // Normalized longitudinal
    this.vLat = { x: 1, y: 0, z: 0 };        // Normalized lateral
    
    // Calibration phase accumulation variables
    this.calibrationBuffer = [];
    this.calibrationDuration = 2000; // 2 seconds calibration window (ms)
    this.calibrationStartTime = null;

    // Filter states
    this.accelFilter = { x: 0, y: 0, z: 0 };
    this.gyroFilter = { x: 0, y: 0, z: 0 };
    this.alphaAccel = 0.2; // Low pass filter factor (0.1 - 0.3 for smoothing)
    this.alphaGravity = 0.02; // Very heavy smoothing to track gravity shift slowly

    // Rolling buffers for sliding windows
    this.accelMagHistory = []; // store { time, mag } for variance
    this.lateralAccelHistory = []; // store { time, val } for swerve/jerk
    this.yawRateHistory = []; // store { time, val } for yaw accel
    this.orientationHistory = []; // store { time, pitch, roll }
    this.speedHistory = []; // store { time, speed } for GPS validation
    
    // Keep reference baseline for attitude (pitch/roll/yaw)
    this.baselineAttitude = { pitch: 0, roll: 0 };

    // Suppression window for potholes/speed breakers
    this.suppressionEndTime = 0;

    // Current frame state variables (accessible within instance helper functions)
    this.currentSpeedKmH = 0;
    this.gpsActive = false;
    this.currentALong = 0;
    this.currentALat = 0;
    this.currentAVert = 0;
    this.currentRYaw = 0;

    // Event timer state machines (to prevent duplicate firing & track durations)
    this.eventTimers = {
      harshBrake: { active: false, startTime: null, peakG: 0 },
      harshAccel: { active: false, startTime: null, peakG: 0 },
      sharpTurn: { active: false, startTime: null, peakG: 0, peakYaw: 0 },
      phoneHandling: { active: false, startTime: null, maxRotation: 0 }
    };
    
    // Cooldown trackers (prevent spamming events)
    this.cooldowns = {
      harshBrake: 0,
      harshAccel: 0,
      sharpTurn: 0,
      swerve: 0,
      excessiveMove: 0,
      phoneHandling: 0
    };
  }

  // Helper vector utilities
  dotProduct(v1, v2) {
    return v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
  }

  crossProduct(v1, v2) {
    return {
      x: v1.y * v2.z - v1.z * v2.y,
      y: v1.z * v2.x - v1.x * v2.z,
      z: v1.x * v2.y - v1.y * v2.x
    };
  }

  magnitude(v) {
    return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  }

  normalize(v) {
    const mag = this.magnitude(v);
    if (mag < 0.0001) return { x: 0, y: 0, z: 0 };
    return { x: v.x / mag, y: v.y / mag, z: v.z / mag };
  }

  subtract(v1, v2) {
    return { x: v1.x - v2.x, y: v1.y - v2.y, z: v1.z - v2.z };
  }

  /**
   * Starts calibration phase.
   */
  startCalibration(mountProfile) {
    this.mountProfile = mountProfile;
    this.isCalibrated = false;
    this.calibrationBuffer = [];
    this.calibrationStartTime = Date.now();
    console.log(`Starting calibration with profile: ${mountProfile}, vehicle: ${this.vehicleProfile}`);
  }

  /**
   * Process a single calibration frame.
   * @param {Object} gravityAccel - accelerationIncludingGravity
   */
  processCalibrationFrame(gravityAccel) {
    this.calibrationBuffer.push({ ...gravityAccel });
    
    const elapsed = Date.now() - this.calibrationStartTime;
    if (elapsed >= this.calibrationDuration) {
      this.completeCalibration();
    }
  }

  /**
   * Completes calibration, calculating the 3D rotation frame.
   */
  completeCalibration() {
    if (this.calibrationBuffer.length === 0) {
      this.isCalibrated = true;
      return;
    }

    // Average the accelerometer with gravity readings
    let sumX = 0, sumY = 0, sumZ = 0;
    this.calibrationBuffer.forEach(f => {
      sumX += f.x;
      sumY += f.y;
      sumZ += f.z;
    });

    const avgGVec = {
      x: sumX / this.calibrationBuffer.length,
      y: sumY / this.calibrationBuffer.length,
      z: sumZ / this.calibrationBuffer.length
    };

    this.gravityVec = avgGVec;
    this.vDown = this.normalize(avgGVec); // Points DOWN along gravity vector

    // Define forward and lateral vectors based on mounting profile
    if (this.mountProfile === 'dashboard') {
      const yAxis = { x: 0, y: 1, z: 0 };
      const yDotDown = this.dotProduct(yAxis, this.vDown);
      const yHoriz = {
        x: yAxis.x - yDotDown * this.vDown.x,
        y: yAxis.y - yDotDown * this.vDown.y,
        z: yAxis.z - yDotDown * this.vDown.z
      };
      
      this.vFwd = this.normalize(yHoriz);
      
      if (this.magnitude(yHoriz) < 0.1) {
        this.vFwd = { x: 0, y: 0, z: -1 }; // local Z axis backward is vehicle forward
      }
    } else {
      // Flat profile (phone lying flat on console/seat)
      this.vFwd = { x: 0, y: 1, z: 0 };
    }

    // Lateral is orthogonal to Fwd and Down
    this.vLat = this.normalize(this.crossProduct(this.vFwd, this.vDown));

    this.isCalibrated = true;
    this.calibrationBuffer = [];
    console.log('Calibration Complete!', {
      vDown: this.vDown,
      vFwd: this.vFwd,
      vLat: this.vLat
    });
  }

  /**
   * Main processor for sensor data frames.
   * @param {Object} motionData - DeviceMotion data frame
   * @param {number} currentSpeedKmH - Current vehicle speed in km/h from GPS
   * @param {boolean} gpsActive - Whether GPS is currently active and updates are received
   */
  processFrame(motionData, currentSpeedKmH = 0, gpsActive = false) {
    if (!motionData) return null;

    const timestamp = Date.now();
    const { acceleration, accelerationIncludingGravity, rotationRate, rotation } = motionData;

    // 1. Handle Calibration
    if (!this.isCalibrated) {
      if (accelerationIncludingGravity) {
        this.processCalibrationFrame(accelerationIncludingGravity);
      }
      return null;
    }

    // 2. Fallback to compute linear acceleration if DeviceMotion.acceleration is null
    let linearAccel = acceleration;
    if (!linearAccel && accelerationIncludingGravity) {
      this.gravityVec = {
        x: this.alphaGravity * accelerationIncludingGravity.x + (1 - this.alphaGravity) * this.gravityVec.x,
        y: this.alphaGravity * accelerationIncludingGravity.y + (1 - this.alphaGravity) * this.gravityVec.y,
        z: this.alphaGravity * accelerationIncludingGravity.z + (1 - this.alphaGravity) * this.gravityVec.z
      };
      this.vDown = this.normalize(this.gravityVec);
      linearAccel = this.subtract(accelerationIncludingGravity, this.gravityVec);
    }

    if (!linearAccel || !rotationRate) return null;

    // Apply low pass filter to raw data to reduce vehicle engine vibrations
    this.accelFilter = {
      x: this.alphaAccel * linearAccel.x + (1 - this.alphaAccel) * this.accelFilter.x,
      y: this.alphaAccel * linearAccel.y + (1 - this.alphaAccel) * this.accelFilter.y,
      z: this.alphaAccel * linearAccel.z + (1 - this.alphaAccel) * this.accelFilter.z
    };

    this.gyroFilter = {
      x: this.alphaAccel * rotationRate.beta + (1 - this.alphaAccel) * this.gyroFilter.x,
      y: this.alphaAccel * rotationRate.gamma + (1 - this.alphaAccel) * this.gyroFilter.y,
      z: this.alphaAccel * rotationRate.alpha + (1 - this.alphaAccel) * this.gyroFilter.z
    };

    // 3. Project Acceleration onto Vehicle Axes
    const aLong = this.dotProduct(this.accelFilter, this.vFwd);
    const aLat = this.dotProduct(this.accelFilter, this.vLat);
    const aVert = this.dotProduct(this.accelFilter, this.vDown);

    // Yaw rate: rotation around the gravity vector (vDown)
    const gyroVec = { x: this.gyroFilter.x, y: this.gyroFilter.y, z: this.gyroFilter.z };
    const rYaw = this.dotProduct(gyroVec, this.vDown);

    // Store current state variables
    this.currentSpeedKmH = currentSpeedKmH;
    this.gpsActive = gpsActive;
    this.currentALong = aLong;
    this.currentALat = aLat;
    this.currentAVert = aVert;
    this.currentRYaw = rYaw;

    // 4. Update speed history (keep last 3 seconds)
    this.speedHistory.push({ time: timestamp, speed: currentSpeedKmH });
    const speedCutoffTime = timestamp - 3000;
    this.speedHistory = this.speedHistory.filter(h => h.time > speedCutoffTime);

    // 5. Vertical Shock Filter (Pothole & Speed Bump Detection)
    // If vertical acceleration magnitude exceeds vertical shock threshold, suppress horizontal events.
    if (Math.abs(aVert) >= this.verticalShockThreshold) {
      if (timestamp > this.suppressionEndTime) {
        console.log(`[Pothole/Bump Filter] Shock detected (${(aVert / G).toFixed(2)}G). Suppressing horizontal events for 1.5s.`);
      }
      this.suppressionEndTime = timestamp + 1500;
    }

    // 6. Update buffers and cooldowns
    this.updateBuffers(timestamp, linearAccel, aLat, rYaw, rotation);
    this.updateCooldowns(timestamp);

    // 7. Run Telematics Event Detection State Machines
    this.detectHarshBraking(timestamp, aLong);
    this.detectHarshAcceleration(timestamp, aLong);
    this.detectSharpTurning(timestamp, aLat, rYaw);
    this.detectSwerveOrAggressiveSteering(timestamp, aLat, rYaw);
    this.detectExcessiveDeviceMovement(timestamp);
    this.detectPhoneHandling(timestamp, rotationRate, rotation, currentSpeedKmH);

    // Return the mapped telemetry for graphing/debugging
    return {
      aLong: aLong / G,
      aLat: aLat / G,
      aVert: aVert / G,
      yawRate: rYaw,
      isCalibrated: this.isCalibrated
    };
  }

  updateBuffers(timestamp, rawAccel, aLat, rYaw, rotation) {
    const cutoffTime = timestamp - 1500; // Keep 1.5 seconds of history

    // Accelerometer magnitude for device motion variance
    const mag = this.magnitude(rawAccel);
    this.accelMagHistory.push({ time: timestamp, val: mag });
    this.accelMagHistory = this.accelMagHistory.filter(h => h.time > cutoffTime);

    // Lateral acceleration for steering jerk
    this.lateralAccelHistory.push({ time: timestamp, val: aLat });
    this.lateralAccelHistory = this.lateralAccelHistory.filter(h => h.time > cutoffTime);

    // Yaw rate for angular acceleration
    this.yawRateHistory.push({ time: timestamp, val: rYaw });
    this.yawRateHistory = this.yawRateHistory.filter(h => h.time > cutoffTime);

    // Pitch/roll for phone tilt detection
    if (rotation) {
      this.orientationHistory.push({
        time: timestamp,
        pitch: rotation.beta,
        roll: rotation.gamma
      });
      
      // Update baseline orientation slowly when not handling phone
      if (this.orientationHistory.length > 50 && !this.eventTimers.phoneHandling.active) {
        let sumPitch = 0, sumRoll = 0;
        const recent = this.orientationHistory.slice(-50);
        recent.forEach(r => {
          sumPitch += r.pitch;
          sumRoll += r.roll;
        });
        this.baselineAttitude = {
          pitch: sumPitch / 50,
          roll: sumRoll / 50
        };
      }
      this.orientationHistory = this.orientationHistory.filter(h => h.time > cutoffTime);
    }
  }

  updateCooldowns(timestamp) {
    Object.keys(this.cooldowns).forEach(key => {
      if (this.cooldowns[key] > 0) {
        this.cooldowns[key] = Math.max(0, this.cooldowns[key] - 16);
      }
    });
  }

  /**
   * Helper to check recent speed differences using a 3-second history.
   * Accounts for GPS latency.
   */
  getRecentSpeedDelta() {
    if (this.speedHistory.length < 5) {
      return { drop: 0, rise: 0, maxSpeed: this.currentSpeedKmH, minSpeed: this.currentSpeedKmH };
    }
    
    let maxSpeed = -Infinity;
    let minSpeed = Infinity;
    this.speedHistory.forEach(h => {
      if (h.speed > maxSpeed) maxSpeed = h.speed;
      if (h.speed < minSpeed) minSpeed = h.speed;
    });
    
    return {
      drop: maxSpeed - this.currentSpeedKmH,
      rise: this.currentSpeedKmH - minSpeed,
      maxSpeed,
      minSpeed
    };
  }

  // ---- TELEMATICS DETECTION ALGORITHMS ----

  detectHarshBraking(timestamp, aLong) {
    const state = this.eventTimers.harshBrake;
    
    // Shock suppression window check
    if (timestamp < this.suppressionEndTime) {
      state.active = false;
      state.startTime = null;
      state.peakG = 0;
      return;
    }

    if (aLong <= this.thresholds.HARSH_BRAKE) {
      if (!state.active) {
        state.active = true;
        state.startTime = timestamp;
        state.peakG = aLong;
      } else {
        if (aLong < state.peakG) state.peakG = aLong;
      }

      const duration = timestamp - state.startTime;
      if (duration >= 800 && this.cooldowns.harshBrake <= 0) {
        // GPS Speed Cross-Validation
        if (this.gpsActive) {
          const speedDelta = this.getRecentSpeedDelta();
          if (speedDelta.drop < 5) {
            // Discard: G-force spike occurred, but speed did not drop by 5 km/h
            state.active = false;
            state.startTime = null;
            state.peakG = 0;
            return;
          }
        }

        const gValue = Math.abs(state.peakG / G);
        this.triggerEvent({
          type: 'Harsh Brake',
          severity: gValue > 0.45 ? 'Severe' : 'Moderate',
          gForce: gValue,
          description: `Harsh braking detected of ${gValue.toFixed(2)}G.`
        });
        this.cooldowns.harshBrake = 4000;
      }
    } else {
      state.active = false;
      state.startTime = null;
      state.peakG = 0;
    }
  }

  detectHarshAcceleration(timestamp, aLong) {
    const state = this.eventTimers.harshAccel;

    // Shock suppression window check
    if (timestamp < this.suppressionEndTime) {
      state.active = false;
      state.startTime = null;
      state.peakG = 0;
      return;
    }

    if (aLong >= this.thresholds.HARSH_ACCEL) {
      if (!state.active) {
        state.active = true;
        state.startTime = timestamp;
        state.peakG = aLong;
      } else {
        if (aLong > state.peakG) state.peakG = aLong;
      }

      const duration = timestamp - state.startTime;
      if (duration >= 1000 && this.cooldowns.harshAccel <= 0) {
        // GPS Speed Cross-Validation
        if (this.gpsActive) {
          const speedDelta = this.getRecentSpeedDelta();
          if (speedDelta.rise < 3) {
            // Discard: G-force spike occurred, but speed did not increase by 3 km/h
            state.active = false;
            state.startTime = null;
            state.peakG = 0;
            return;
          }
        }

        const gValue = state.peakG / G;
        this.triggerEvent({
          type: 'Harsh Acceleration',
          severity: gValue > 0.38 ? 'Severe' : 'Moderate',
          gForce: gValue,
          description: `Harsh acceleration detected of ${gValue.toFixed(2)}G.`
        });
        this.cooldowns.harshAccel = 4000;
      }
    } else {
      state.active = false;
      state.startTime = null;
      state.peakG = 0;
    }
  }

  detectSharpTurning(timestamp, aLat, rYaw) {
    const state = this.eventTimers.sharpTurn;
    
    // Shock suppression window check
    if (timestamp < this.suppressionEndTime) {
      state.active = false;
      state.startTime = null;
      state.peakG = 0;
      state.peakYaw = 0;
      return;
    }

    const lateralMag = Math.abs(aLat);
    const yawMag = Math.abs(rYaw);

    if (lateralMag >= this.thresholds.SHARP_TURN_ACCEL && yawMag >= this.thresholds.SHARP_TURN_YAW) {
      if (!state.active) {
        state.active = true;
        state.startTime = timestamp;
        state.peakG = lateralMag;
        state.peakYaw = yawMag;
      } else {
        if (lateralMag > state.peakG) state.peakG = lateralMag;
        if (yawMag > state.peakYaw) state.peakYaw = yawMag;
      }

      const duration = timestamp - state.startTime;
      if (duration >= 1000 && this.cooldowns.sharpTurn <= 0) {
        const gValue = state.peakG / G;
        this.triggerEvent({
          type: 'Sharp Turn',
          severity: gValue > 0.45 ? 'Severe' : 'Moderate',
          gForce: gValue,
          description: `Sharp turn detected at ${gValue.toFixed(2)}G.`
        });
        this.cooldowns.sharpTurn = 5000;
      }
    } else {
      state.active = false;
      state.startTime = null;
      state.peakG = 0;
      state.peakYaw = 0;
    }
  }

  detectSwerveOrAggressiveSteering(timestamp, aLat, rYaw) {
    // Shock suppression window check
    if (timestamp < this.suppressionEndTime) return;

    if (this.cooldowns.swerve > 0 || this.lateralAccelHistory.length < 10) return;

    const currentLatForce = Math.abs(aLat);
    if (currentLatForce < 0.15 * G) return;
    const currentYawRate = Math.abs(rYaw);

    const recentAcc = this.lateralAccelHistory.slice(-5);
    const firstAcc = recentAcc[0];
    const lastAcc = recentAcc[recentAcc.length - 1];
    const dtSec = (lastAcc.time - firstAcc.time) / 1000;

    if (dtSec > 0.05) {
      const jerk = Math.abs(lastAcc.val - firstAcc.val) / dtSec;

      const recentYaw = this.yawRateHistory.slice(-5);
      const firstYaw = recentYaw[0];
      const lastYaw = recentYaw[recentYaw.length - 1];
      const yawAccel = Math.abs(lastYaw.val - firstYaw.val) / dtSec;

      const isJerkTrigger = jerk >= this.thresholds.SWERVE_JERK && currentLatForce >= 0.15 * G;
      const isYawTrigger = yawAccel >= this.thresholds.SWERVE_YAW_ACCEL && currentYawRate >= 0.20;

      if (isJerkTrigger || isYawTrigger) {
        const peakG = Math.max(currentLatForce, Math.abs(lastAcc.val)) / G;
        
        // Defensive Swerving Check (contextual score adjustment)
        // If driver brakes or is driving slowly, it's defensive dodge, not aggressive weaving.
        const isDefensive = (this.currentALong < -0.15 * G) || (this.currentSpeedKmH < 20);

        this.triggerEvent({
          type: 'Aggressive Steering',
          severity: 'Moderate',
          gForce: peakG,
          isDefensive: isDefensive,
          description: isDefensive
            ? `Defensive swerve/dodge detected (Peak: ${peakG.toFixed(2)}G).`
            : `Aggressive steering/swerve detected (Peak: ${peakG.toFixed(2)}G).`
        });
        this.cooldowns.swerve = 3000;
      }
    }
  }

  detectExcessiveDeviceMovement(timestamp) {
    if (this.cooldowns.excessiveMove > 0 || this.accelMagHistory.length < 20) return;

    let sum = 0;
    this.accelMagHistory.forEach(h => sum += h.val);
    const mean = sum / this.accelMagHistory.length;

    let varianceSum = 0;
    this.accelMagHistory.forEach(h => {
      varianceSum += Math.pow(h.val - mean, 2);
    });
    const variance = varianceSum / this.accelMagHistory.length;

    if (variance >= this.thresholds.EXCESSIVE_MOVE_VAR) {
      this.triggerEvent({
        type: 'Excessive Device Movement',
        severity: 'Moderate',
        gForce: mean / G,
        description: 'Excessive device movement. Place the phone in a secure mount or console holder.'
      });
      this.cooldowns.excessiveMove = 6000;
    }
  }

  detectPhoneHandling(timestamp, rotationRate, rotation, currentSpeedKmH) {
    if (currentSpeedKmH < 5) {
      this.eventTimers.phoneHandling.active = false;
      return;
    }

    if (this.cooldowns.phoneHandling > 0 || !rotationRate || !rotation) return;

    const state = this.eventTimers.phoneHandling;

    const rotSpeed = Math.sqrt(
      Math.pow(rotationRate.alpha, 2) + 
      Math.pow(rotationRate.beta, 2) + 
      Math.pow(rotationRate.gamma, 2)
    );

    const pitchDelta = Math.abs(rotation.beta - this.baselineAttitude.pitch);
    const rollDelta = Math.abs(rotation.gamma - this.baselineAttitude.roll);

    if (rotSpeed >= this.thresholds.PHONE_ROTATION && (pitchDelta >= this.thresholds.PHONE_ORIENTATION_DELTA || rollDelta >= this.thresholds.PHONE_ORIENTATION_DELTA)) {
      if (!state.active) {
        state.active = true;
        state.startTime = timestamp;
        state.maxRotation = rotSpeed;
      } else {
        if (rotSpeed > state.maxRotation) state.maxRotation = rotSpeed;
      }

      const duration = timestamp - state.startTime;
      if (duration >= 600) {
        this.triggerEvent({
          type: 'Phone Handling',
          severity: 'Severe',
          gForce: 0,
          description: 'Possible phone handling detected while driving! Do not use the phone.'
        });
        this.cooldowns.phoneHandling = 10000;
        state.active = false;
      }
    } else {
      if (rotSpeed < 0.1) {
        state.active = false;
        state.startTime = null;
        state.maxRotation = 0;
      }
    }
  }

  triggerEvent(eventData) {
    const event = {
      timestamp: Date.now(),
      type: eventData.type,
      severity: eventData.severity,
      gForce: eventData.gForce,
      isDefensive: !!eventData.isDefensive,
      description: eventData.description
    };
    
    console.log('TELEMATICS EVENT:', event);
    this.onEventDetected(event);
  }
}
