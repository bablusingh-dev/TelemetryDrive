import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Switch,
  Modal,
  Alert,
  StatusBar,
  ActivityIndicator
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Polyline, Circle as SvgCircle } from 'react-native-svg';

// Custom modules
import { theme } from './src/styles/theme';
import { initDatabase, getAllDrives, getDriveDetails, deleteDrive, clearAllData, getLifetimeStats, updateDriveFeedback } from './src/services/database';
import { useDrivingSession, PENALTIES } from './src/hooks/useDrivingSession';
import { SafetyGauge } from './src/components/SafetyGauge';
import { SensorVisualizer } from './src/components/SensorVisualizer';
import { MetricCard } from './src/components/MetricCard';
import { DrivingMap } from './src/components/DrivingMap';
import { getAISettings, saveAISettings, generateCoachingFeedback } from './src/services/aiFeedback';

function AppContent() {
  const db = useSQLiteContext();
  const session = useDrivingSession();

  // Navigation state
  const [activeTab, setActiveTab] = useState('dashboard'); // 'dashboard', 'history', 'settings'
  const [showSummary, setShowSummary] = useState(false);
  const [selectedSummary, setSelectedSummary] = useState(null); // Detailed summary for a selected drive

  // History & stats states
  const [driveHistory, setDriveHistory] = useState([]);
  const [lifetimeStats, setLifetimeStats] = useState(null);
  
  // Settings states
  const [mountProfile, setMountProfile] = useState('dashboard'); // 'dashboard' or 'flat'
  const [vehicleProfile, setVehicleProfile] = useState('sedan'); // 'sedan', 'suv', 'hatchback', 'rickshaw'
  const [aiProvider, setAiProvider] = useState('gemini');
  const [apiKey, setApiKey] = useState('');
  const [aiModel, setAiModel] = useState('gemini-1.5-flash');

  // AI loading feedback states
  const [generatingFeedback, setGeneratingFeedback] = useState(false);
  const [activeFeedback, setActiveFeedback] = useState('');

  // Load history and settings on mount
  useEffect(() => {
    loadHistoryData();
    loadSettings();
  }, []);

  const loadHistoryData = async () => {
    try {
      const history = await getAllDrives(db);
      setDriveHistory(history);
      const stats = await getLifetimeStats(db);
      setLifetimeStats(stats);
    } catch (e) {
      console.error('Failed to load history data:', e);
    }
  };

  const loadSettings = async () => {
    const s = await getAISettings();
    setAiProvider(s.provider);
    setApiKey(s.apiKey);
    setAiModel(s.model);
    
    const mount = await AsyncStorage.getItem('@settings_mount_profile') || 'dashboard';
    setMountProfile(mount);

    const vehicle = await AsyncStorage.getItem('@settings_vehicle_profile') || 'sedan';
    setVehicleProfile(vehicle);
  };

  const handleSaveSettings = async () => {
    await saveAISettings({ provider: aiProvider, apiKey, model: aiModel });
    await AsyncStorage.setItem('@settings_mount_profile', mountProfile);
    await AsyncStorage.setItem('@settings_vehicle_profile', vehicleProfile);
    Alert.alert('Success', 'Settings saved successfully!');
  };

  // Start Driving handler
  const handleStartDrive = async () => {
    const success = await session.startSession(mountProfile, vehicleProfile);
    if (!success) {
      Alert.alert('Error', 'Failed to initialize sensors. Check your permissions.');
    }
  };

  // End Driving handler
  const handleEndDrive = async () => {
    const summary = await session.endSession();
    if (summary) {
      setSelectedSummary(summary);
      setShowSummary(true);
      loadHistoryData(); // Refresh list

      // Trigger AI feedback if API key is provided
      if (apiKey && apiKey.trim() !== '') {
        setGeneratingFeedback(true);
        setActiveFeedback('AI Coach is analyzing your drive...');
        try {
          const feedbackText = await generateCoachingFeedback(summary);
          setActiveFeedback(feedbackText);
          
          // Save feedback in database
          if (summary.id) {
            await updateDriveFeedback(db, summary.id, feedbackText);
            loadHistoryData(); // Refresh history with feedback
          }
        } catch (err) {
          console.error(err);
          setActiveFeedback('Failed to generate coaching feedback.');
        } finally {
          setGeneratingFeedback(false);
        }
      } else {
        setActiveFeedback('Provide an API key in Settings to receive AI-generated coaching feedback.');
      }
    }
  };

  // View detailed summary from history
  const handleViewDriveDetails = async (driveId) => {
    try {
      const details = await getDriveDetails(db, driveId);
      if (details) {
        // Adapt database keys to hook summary structure
        const mappedDetails = {
          id: details.id,
          startTime: details.start_time,
          endTime: details.end_time,
          score: details.score,
          rating: details.rating,
          distance: details.distance,
          duration: details.duration,
          avgSpeed: details.avg_speed,
          maxG: details.max_g,
          routeCoords: details.route_coords,
          events: details.events.map(e => ({
            timestamp: e.timestamp,
            type: e.type,
            severity: e.severity,
            gForce: e.g_force,
            description: e.description,
            latitude: e.latitude,
            longitude: e.longitude
          })),
          aiFeedback: details.ai_feedback
        };
        setSelectedSummary(mappedDetails);
        setActiveFeedback(details.ai_feedback || 'No AI feedback generated for this drive.');
        setShowSummary(true);
      }
    } catch (e) {
      console.error(e);
      Alert.alert('Error', 'Failed to load drive details.');
    }
  };

  // Delete drive from history
  const handleDeleteDrive = async (driveId) => {
    Alert.alert(
      'Confirm Delete',
      'Are you sure you want to delete this drive record?',
      [
        { text: 'Cancel', style: 'cancel' },
        { 
          text: 'Delete', 
          style: 'destructive',
          onPress: async () => {
            await deleteDrive(db, driveId);
            loadHistoryData();
          }
        }
      ]
    );
  };

  // Helper formatting functions
  const formatDuration = (secs) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const formatDate = (timestamp) => {
    const d = new Date(timestamp);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  // Simple SVG Line Chart generator for score history
  const renderHistoryTrendChart = () => {
    if (driveHistory.length < 2) return null;
    
    const chartWidth = 320;
    const chartHeight = 80;
    const padding = 10;
    
    // Get scores in chronological order
    const scores = driveHistory.slice(0, 10).map(d => d.score).reverse();
    
    const stepX = (chartWidth - padding * 2) / (scores.length - 1);
    const scaleY = (chartHeight - padding * 2) / 100;
    
    const points = scores.map((s, index) => {
      const x = padding + index * stepX;
      // Flip Y because SVG 0 is top
      const y = chartHeight - padding - s * scaleY;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');

    return (
      <View style={styles.chartWell}>
        <Text style={styles.chartTitle}>Safety Score Trend (Last 10 Drives)</Text>
        <Svg width={chartWidth} height={chartHeight}>
          {/* Trend Line */}
          <Polyline
            fill="none"
            stroke={theme.colors.primary}
            strokeWidth="3"
            points={points}
          />
          {/* Points dot overlay */}
          {scores.map((s, index) => {
            const x = padding + index * stepX;
            const y = chartHeight - padding - s * scaleY;
            return (
              <SvgCircle
                key={index}
                cx={x}
                cy={y}
                r="4"
                fill={s >= 90 ? theme.colors.success : s >= 70 ? theme.colors.warning : theme.colors.danger}
                stroke={theme.colors.background}
                strokeWidth="1.5"
              />
            );
          })}
        </Svg>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.mainContainer}>
      <StatusBar barStyle="light-content" backgroundColor={theme.colors.background} />
      
      {/* HEADER */}
      <View style={styles.appHeader}>
        <View style={styles.appTitleContainer}>
          <MaterialCommunityIcons name="shield-car" size={26} color={theme.colors.primary} />
          <Text style={styles.appTitle}>Telemetry<Text style={{ color: theme.colors.primary }}>Drive</Text></Text>
        </View>
        <View style={styles.sensorBadge}>
          <View style={[styles.sensorDot, { backgroundColor: session.isDriving ? theme.colors.success : theme.colors.textSecondary }]} />
          <Text style={styles.sensorBadgeText}>{session.isDriving ? 'ACTIVE DRIVE' : 'STANDBY'}</Text>
        </View>
      </View>

      {/* ACTIVE DRIVING MODE MODAL */}
      <Modal visible={session.isDriving} animationType="slide">
        <SafeAreaView style={styles.drivingModalContainer}>
          <StatusBar barStyle="light-content" backgroundColor="#0B0F19" />
          
          {/* Alerts Ticker Banner */}
          {session.activeAlert && (
            <View style={[styles.alertBanner, { backgroundColor: session.activeAlert.severity === 'Severe' ? theme.colors.danger : theme.colors.warning }]}>
              <MaterialCommunityIcons name="alert-circle" size={20} color="#FFFFFF" />
              <Text style={styles.alertBannerText}>
                {session.activeAlert.type.toUpperCase()}: {session.activeAlert.description}
              </Text>
            </View>
          )}

          <ScrollView contentContainerStyle={styles.drivingScrollContent}>
            
            {/* Score Ring Section */}
            <View style={styles.gaugeSection}>
              {session.isCalibrating ? (
                <View style={styles.calibratingContainer}>
                  <Text style={styles.calibratingTitle}>Calibrating Sensors...</Text>
                  <Text style={styles.calibratingSubtitle}>Please keep device stable in vehicle mount</Text>
                </View>
              ) : (
                <SafetyGauge score={session.score} size={220} />
              )}
            </View>

            {/* Simulated controls / Mock data runner */}
            <View style={styles.mockPanelContainer}>
              <Text style={styles.mockPanelTitle}>TELEMATICS EVENT SIMULATOR</Text>
              <View style={styles.mockBtnRow}>
                <TouchableOpacity style={styles.mockBtn} onPress={() => session.triggerMockEvent('Harsh Brake')}>
                  <MaterialCommunityIcons name="car-brake-alert" size={16} color={theme.colors.danger} />
                  <Text style={styles.mockBtnText}>Brake</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.mockBtn} onPress={() => session.triggerMockEvent('Harsh Acceleration')}>
                  <MaterialCommunityIcons name="speedometer" size={16} color={theme.colors.accentOrange} />
                  <Text style={styles.mockBtnText}>Accel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.mockBtn} onPress={() => session.triggerMockEvent('Sharp Turn')}>
                  <MaterialCommunityIcons name="swap-horizontal" size={16} color={theme.colors.warning} />
                  <Text style={styles.mockBtnText}>Turn</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.mockBtnRow}>
                <TouchableOpacity style={styles.mockBtn} onPress={() => session.triggerMockEvent('Aggressive Steering')}>
                  <MaterialCommunityIcons name="gesture-swipe-horizontal" size={16} color={theme.colors.primary} />
                  <Text style={styles.mockBtnText}>Swerve</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.mockBtn} onPress={() => session.triggerMockEvent('Excessive Device Movement')}>
                  <MaterialCommunityIcons name="cellphone-off" size={16} color={theme.colors.textSecondary} />
                  <Text style={styles.mockBtnText}>Move</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.mockBtn} onPress={() => session.triggerMockEvent('Phone Handling')}>
                  <MaterialCommunityIcons name="cellphone" size={16} color="#9333EA" />
                  <Text style={styles.mockBtnText}>Phone</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Metrics cards */}
            <View style={styles.metricsGrid}>
              <View style={styles.metricsRow}>
                <MetricCard label="SPEED" value={Math.round(session.currentSpeed)} unit="km/h" icon="speedometer" />
                <MetricCard label="DURATION" value={formatDuration(session.duration)} unit="" icon="clock-outline" color={theme.colors.accentBlue} />
              </View>
              <View style={styles.metricsRow}>
                <MetricCard label="DISTANCE" value={session.distance.toFixed(2)} unit="km" icon="map-marker-distance" color={theme.colors.accentGreen} />
                <MetricCard label="MAX SPEED" value={Math.round(session.maxSpeed)} unit="km/h" icon="rocket" color={theme.colors.accentOrange} />
              </View>
            </View>

            {/* Real-time map */}
            <DrivingMap routeCoords={session.routeCoords} events={session.events} style={styles.liveMap} />

            {/* Waveform Telemetry Visualizer */}
            <SensorVisualizer liveTelemetry={session.liveTelemetry} />

            {/* Real-time events log list */}
            {session.events.length > 0 && (
              <View style={styles.realTimeEventWell}>
                <Text style={styles.eventWellTitle}>Active Event Log ({session.events.length})</Text>
                {session.events.slice(0, 4).map((evt, idx) => (
                  <View key={idx} style={styles.liveEventItem}>
                    <MaterialCommunityIcons 
                      name="alert-circle" 
                      size={16} 
                      color={evt.severity === 'Severe' ? theme.colors.danger : theme.colors.warning} 
                    />
                    <View style={styles.liveEventTextContainer}>
                      <Text style={styles.liveEventTitle}>{evt.type}</Text>
                      <Text style={styles.liveEventDesc}>{evt.description}</Text>
                    </View>
                    <Text style={styles.liveEventTime}>{formatDuration(Math.round((Date.now() - evt.timestamp) / 1000))} ago</Text>
                  </View>
                ))}
              </View>
            )}

            {/* End Drive Button */}
            <TouchableOpacity style={styles.endDriveBtn} onPress={handleEndDrive}>
              <MaterialCommunityIcons name="stop-circle" size={24} color="#FFFFFF" />
              <Text style={styles.endDriveBtnText}>End Drive & Analyze</Text>
            </TouchableOpacity>

          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* SESSION SUMMARY DETAIL MODAL */}
      <Modal visible={showSummary} animationType="slide">
        <SafeAreaView style={styles.summaryModalContainer}>
          <StatusBar barStyle="light-content" backgroundColor="#0B0F19" />
          
          <View style={styles.summaryHeader}>
            <Text style={styles.summaryHeaderTitle}>Drive Summary</Text>
            <TouchableOpacity style={styles.closeSummaryBtn} onPress={() => { setShowSummary(false); setSelectedSummary(null); }}>
              <MaterialCommunityIcons name="close" size={24} color={theme.colors.textPrimary} />
            </TouchableOpacity>
          </View>

          {selectedSummary && (
            <ScrollView contentContainerStyle={styles.summaryScrollContent}>
              
              {/* Score results card */}
              <View style={styles.summaryScoreCard}>
                <View style={styles.scoreRowLarge}>
                  <Text style={styles.scoreNumber}>{selectedSummary.score}</Text>
                  <View style={styles.ratingBadge}>
                    <Text style={styles.ratingBadgeText}>{selectedSummary.rating}</Text>
                  </View>
                </View>
                <Text style={styles.scoreLabel}>Final Driving Safety Score</Text>
              </View>

              {/* Stats Grid */}
              <View style={styles.metricsGrid}>
                <View style={styles.metricsRow}>
                  <MetricCard label="DURATION" value={formatDuration(selectedSummary.duration)} unit="" icon="clock-outline" color={theme.colors.accentBlue} />
                  <MetricCard label="DISTANCE" value={selectedSummary.distance.toFixed(2)} unit="km" icon="map-marker-distance" color={theme.colors.accentGreen} />
                </View>
                <View style={styles.metricsRow}>
                  <MetricCard label="AVG SPEED" value={selectedSummary.avgSpeed} unit="km/h" icon="speedometer" />
                  <MetricCard label="MAX G-FORCE" value={selectedSummary.maxG} unit="G" icon="axis-arrow" color={theme.colors.accentOrange} />
                </View>
              </View>

              {/* Event Breakdown */}
              <View style={styles.summaryBreakdownCard}>
                <Text style={styles.cardSectionTitle}>Telemetry Event Count</Text>
                
                {selectedSummary.events.length === 0 ? (
                  <View style={styles.perfectDriveContainer}>
                    <MaterialCommunityIcons name="trophy-award" size={40} color={theme.colors.success} />
                    <Text style={styles.perfectDriveTitle}>Perfect Driving!</Text>
                    <Text style={styles.perfectDriveText}>No telemetry violations detected during this drive.</Text>
                  </View>
                ) : (
                  <View>
                    {/* Render counts per event category */}
                    {Object.keys(PENALTIES).map(type => {
                      const count = selectedSummary.events.filter(e => e.type === type).length;
                      if (count === 0) return null;
                      return (
                        <View key={type} style={styles.breakdownItem}>
                          <View style={styles.breakdownItemLeft}>
                            <MaterialCommunityIcons name="alert-outline" size={18} color={theme.colors.warning} style={{ marginRight: 8 }} />
                            <Text style={styles.breakdownLabel}>{type}</Text>
                          </View>
                          <Text style={styles.breakdownCount}>{count}x <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>(-{count * PENALTIES[type]} pts)</Text></Text>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>

              {/* AI generated coaching feedback */}
              <View style={styles.aiFeedbackCard}>
                <View style={styles.aiFeedbackHeader}>
                  <MaterialCommunityIcons name="robot" size={20} color={theme.colors.primary} />
                  <Text style={styles.aiFeedbackTitle}>AI Driving Coach</Text>
                </View>
                
                {generatingFeedback ? (
                  <View style={styles.aiLoadingContainer}>
                    <ActivityIndicator size="small" color={theme.colors.primary} />
                    <Text style={styles.aiFeedbackText}>Analysing telemetry vectors...</Text>
                  </View>
                ) : (
                  <Text style={styles.aiFeedbackContent}>{activeFeedback}</Text>
                )}
              </View>

              {/* Route Map replay */}
              <Text style={styles.mapHeading}>Route Replay</Text>
              <DrivingMap routeCoords={selectedSummary.routeCoords} events={selectedSummary.events} style={styles.summaryMap} />

              {/* Timeline of events */}
              {selectedSummary.events.length > 0 && (
                <View style={styles.timelineCard}>
                  <Text style={styles.cardSectionTitle}>Violations Timeline</Text>
                  {selectedSummary.events.map((evt, idx) => (
                    <View key={idx} style={styles.timelineItem}>
                      <View style={styles.timelinePoint} />
                      <View style={styles.timelineContent}>
                        <Text style={styles.timelineTime}>{formatDuration(Math.round((evt.timestamp - selectedSummary.startTime) / 1000))}</Text>
                        <Text style={styles.timelineTitle}>{evt.type}</Text>
                        <Text style={styles.timelineDesc}>{evt.description}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}

            </ScrollView>
          )}
        </SafeAreaView>
      </Modal>

      {/* CORE SCREENS TAB ROUTER */}
      <View style={styles.contentContainer}>
        {activeTab === 'dashboard' && (
          <ScrollView contentContainerStyle={styles.tabContent}>
            
            {/* Dashboard Welcome Header */}
            <View style={styles.welcomeContainer}>
              <Text style={styles.welcomeTitle}>Drive Smarter.</Text>
              <Text style={styles.welcomeSubtitle}>Track your metrics, improve your scoring, save fuel.</Text>
            </View>

            {/* Choose Mount profile */}
            <View style={styles.mountSelectCard}>
              <Text style={styles.cardSectionTitle}>Device Mount Position</Text>
              <View style={styles.mountRow}>
                <TouchableOpacity 
                  style={[styles.mountOption, mountProfile === 'dashboard' && styles.mountOptionActive]}
                  onPress={async () => {
                    setMountProfile('dashboard');
                    await AsyncStorage.setItem('@settings_mount_profile', 'dashboard');
                  }}
                >
                  <MaterialCommunityIcons name="dock-window" size={24} color={mountProfile === 'dashboard' ? theme.colors.primary : theme.colors.textSecondary} />
                  <Text style={[styles.mountText, mountProfile === 'dashboard' && styles.mountTextActive]}>Dashboard Mount</Text>
                </TouchableOpacity>

                <TouchableOpacity 
                  style={[styles.mountOption, mountProfile === 'flat' && styles.mountOptionActive]}
                  onPress={async () => {
                    setMountProfile('flat');
                    await AsyncStorage.setItem('@settings_mount_profile', 'flat');
                  }}
                >
                  <MaterialCommunityIcons name="cellphone-text" size={24} color={mountProfile === 'flat' ? theme.colors.primary : theme.colors.textSecondary} />
                  <Text style={[styles.mountText, mountProfile === 'flat' && styles.mountTextActive]}>Flat on Console</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Choose Vehicle profile */}
            <View style={styles.mountSelectCard}>
              <Text style={styles.cardSectionTitle}>Vehicle Calibration Profile</Text>
              <View style={styles.mountRow}>
                <TouchableOpacity 
                  style={[styles.mountOption, vehicleProfile === 'sedan' && styles.mountOptionActive]}
                  onPress={async () => {
                    setVehicleProfile('sedan');
                    await AsyncStorage.setItem('@settings_vehicle_profile', 'sedan');
                  }}
                >
                  <MaterialCommunityIcons name="car" size={24} color={vehicleProfile === 'sedan' ? theme.colors.primary : theme.colors.textSecondary} />
                  <Text style={[styles.mountText, vehicleProfile === 'sedan' && styles.mountTextActive]}>Sedan</Text>
                </TouchableOpacity>

                <TouchableOpacity 
                  style={[styles.mountOption, vehicleProfile === 'hatchback' && styles.mountOptionActive]}
                  onPress={async () => {
                    setVehicleProfile('hatchback');
                    await AsyncStorage.setItem('@settings_vehicle_profile', 'hatchback');
                  }}
                >
                  <MaterialCommunityIcons name="car-sports" size={24} color={vehicleProfile === 'hatchback' ? theme.colors.primary : theme.colors.textSecondary} />
                  <Text style={[styles.mountText, vehicleProfile === 'hatchback' && styles.mountTextActive]}>Hatchback</Text>
                </TouchableOpacity>
              </View>
              
              <View style={[styles.mountRow, { marginTop: 8 }]}>
                <TouchableOpacity 
                  style={[styles.mountOption, vehicleProfile === 'suv' && styles.mountOptionActive]}
                  onPress={async () => {
                    setVehicleProfile('suv');
                    await AsyncStorage.setItem('@settings_vehicle_profile', 'suv');
                  }}
                >
                  <MaterialCommunityIcons name="car-side" size={24} color={vehicleProfile === 'suv' ? theme.colors.primary : theme.colors.textSecondary} />
                  <Text style={[styles.mountText, vehicleProfile === 'suv' && styles.mountTextActive]}>SUV / Jeep</Text>
                </TouchableOpacity>

                <TouchableOpacity 
                  style={[styles.mountOption, vehicleProfile === 'rickshaw' && styles.mountOptionActive]}
                  onPress={async () => {
                    setVehicleProfile('rickshaw');
                    await AsyncStorage.setItem('@settings_vehicle_profile', 'rickshaw');
                  }}
                >
                  <MaterialCommunityIcons name="motorbike" size={24} color={vehicleProfile === 'rickshaw' ? theme.colors.primary : theme.colors.textSecondary} />
                  <Text style={[styles.mountText, vehicleProfile === 'rickshaw' && styles.mountTextActive]}>Auto / Bike</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Dashboard Quick Stats */}
            {lifetimeStats && lifetimeStats.totalDrives > 0 ? (
              <View style={styles.statsCard}>
                <Text style={styles.cardSectionTitle}>Lifetime Analytics</Text>
                <View style={styles.statsRow}>
                  <View style={styles.statColumn}>
                    <Text style={styles.statLabel}>AVG SCORE</Text>
                    <Text style={[styles.statValue, { color: lifetimeStats.avgScore >= 90 ? theme.colors.success : theme.colors.warning }]}>
                      {lifetimeStats.avgScore}
                    </Text>
                  </View>
                  <View style={styles.statColumn}>
                    <Text style={styles.statLabel}>TOTAL DIST</Text>
                    <Text style={styles.statValue}>{lifetimeStats.totalDistance.toFixed(1)} <Text style={styles.statUnit}>km</Text></Text>
                  </View>
                  <View style={styles.statColumn}>
                    <Text style={styles.statLabel}>DRIVES LOGGED</Text>
                    <Text style={styles.statValue}>{lifetimeStats.totalDrives}</Text>
                  </View>
                </View>
              </View>
            ) : (
              <View style={styles.statsCard}>
                <Text style={styles.cardSectionTitle}>No drive records found</Text>
                <Text style={styles.emptyText}>Start your first driving session to begin building your telemetry profile.</Text>
              </View>
            )}

            {/* Start Drive CTA */}
            <TouchableOpacity style={styles.startDriveBtn} onPress={handleStartDrive}>
              <MaterialCommunityIcons name="steering" size={24} color="#FFFFFF" />
              <Text style={styles.startDriveBtnText}>Start Driving Session</Text>
            </TouchableOpacity>

          </ScrollView>
        )}

        {activeTab === 'history' && (
          <ScrollView contentContainerStyle={styles.tabContent}>
            
            <Text style={styles.screenHeading}>Drive Logs</Text>
            
            {/* Historical Score trend chart */}
            {renderHistoryTrendChart()}

            {driveHistory.length === 0 ? (
              <View style={styles.emptyHistoryContainer}>
                <MaterialCommunityIcons name="history" size={48} color={theme.colors.textSecondary} />
                <Text style={styles.emptyText}>Your completed drives will appear here.</Text>
              </View>
            ) : (
              <View style={styles.historyList}>
                {driveHistory.map((drive) => (
                  <TouchableOpacity 
                    key={drive.id} 
                    style={styles.historyItem}
                    onPress={() => handleViewDriveDetails(drive.id)}
                  >
                    <View style={styles.historyItemLeft}>
                      <View style={[styles.scoreBadgeCircle, { 
                        borderColor: drive.score >= 95 ? theme.colors.success : drive.score >= 85 ? theme.colors.primary : drive.score >= 70 ? theme.colors.warning : theme.colors.danger 
                      }]}>
                        <Text style={styles.scoreBadgeTextSmall}>{drive.score}</Text>
                      </View>
                      <View style={{ marginLeft: 12 }}>
                        <Text style={styles.historyDate}>{formatDate(drive.start_time)}</Text>
                        <Text style={styles.historySub}>{drive.distance.toFixed(1)} km  •  {formatDuration(drive.duration)}</Text>
                      </View>
                    </View>
                    
                    <View style={styles.historyItemRight}>
                      <TouchableOpacity 
                        style={styles.deleteHistoryBtn} 
                        onPress={() => handleDeleteDrive(drive.id)}
                      >
                        <MaterialCommunityIcons name="trash-can-outline" size={20} color={theme.colors.danger} />
                      </TouchableOpacity>
                      <MaterialCommunityIcons name="chevron-right" size={24} color={theme.colors.textSecondary} />
                    </View>
                  </TouchableOpacity>
                ))}

                <TouchableOpacity 
                  style={styles.clearAllBtn}
                  onPress={() => {
                    Alert.alert(
                      'Clear Database',
                      'This will delete ALL driving session logs. Are you sure?',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        { 
                          text: 'Clear All', 
                          style: 'destructive',
                          onPress: async () => {
                            await clearAllData(db);
                            loadHistoryData();
                          }
                        }
                      ]
                    );
                  }}
                >
                  <Text style={styles.clearAllBtnText}>Clear All Driving Logs</Text>
                </TouchableOpacity>
              </View>
            )}

          </ScrollView>
        )}

        {activeTab === 'settings' && (
          <ScrollView contentContainerStyle={styles.tabContent}>
            
            <Text style={styles.screenHeading}>Configuration</Text>

            <View style={styles.settingsGroup}>
              <Text style={styles.settingsGroupTitle}>AI Safety Coach (Optional)</Text>
              
              <Text style={styles.inputLabel}>API PROVIDER</Text>
              <View style={styles.providerRow}>
                <TouchableOpacity 
                  style={[styles.providerBtn, aiProvider === 'gemini' && styles.providerBtnActive]}
                  onPress={() => { setAiProvider('gemini'); setAiModel('gemini-1.5-flash'); }}
                >
                  <Text style={[styles.providerBtnText, aiProvider === 'gemini' && styles.providerBtnTextActive]}>Google Gemini</Text>
                </TouchableOpacity>
                <TouchableOpacity 
                  style={[styles.providerBtn, aiProvider === 'openai' && styles.providerBtnActive]}
                  onPress={() => { setAiProvider('openai'); setAiModel('gpt-4o-mini'); }}
                >
                  <Text style={[styles.providerBtnText, aiProvider === 'openai' && styles.providerBtnTextActive]}>OpenAI</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.inputLabel}>API KEY</Text>
              <TextInput
                style={styles.apiKeyInput}
                placeholder="Enter your private API key..."
                placeholderTextColor={theme.colors.textSecondary}
                secureTextEntry
                value={apiKey}
                onChangeText={setApiKey}
              />

              <Text style={styles.inputLabel}>MODEL SELECTION</Text>
              <View style={styles.modelRow}>
                {aiProvider === 'gemini' ? (
                  <>
                    <TouchableOpacity 
                      style={[styles.modelBtn, aiModel === 'gemini-1.5-flash' && styles.modelBtnActive]}
                      onPress={() => setAiModel('gemini-1.5-flash')}
                    >
                      <Text style={styles.modelBtnText}>1.5 Flash</Text>
                    </TouchableOpacity>
                    <TouchableOpacity 
                      style={[styles.modelBtn, aiModel === 'gemini-1.5-pro' && styles.modelBtnActive]}
                      onPress={() => setAiModel('gemini-1.5-pro')}
                    >
                      <Text style={styles.modelBtnText}>1.5 Pro</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <>
                    <TouchableOpacity 
                      style={[styles.modelBtn, aiModel === 'gpt-4o-mini' && styles.modelBtnActive]}
                      onPress={() => setAiModel('gpt-4o-mini')}
                    >
                      <Text style={styles.modelBtnText}>GPT-4o Mini</Text>
                    </TouchableOpacity>
                    <TouchableOpacity 
                      style={[styles.modelBtn, aiModel === 'gpt-4o' && styles.modelBtnActive]}
                      onPress={() => setAiModel('gpt-4o')}
                    >
                      <Text style={styles.modelBtnText}>GPT-4o</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </View>

            <TouchableOpacity style={styles.saveSettingsBtn} onPress={handleSaveSettings}>
              <Text style={styles.saveSettingsBtnText}>Save Configurations</Text>
            </TouchableOpacity>

          </ScrollView>
        )}
      </View>

      {/* BOTTOM TAB BAR NAVIGATION */}
      {!session.isDriving && (
        <View style={styles.tabBar}>
          <TouchableOpacity 
            style={[styles.tabItem, activeTab === 'dashboard' && styles.tabItemActive]}
            onPress={() => setActiveTab('dashboard')}
          >
            <MaterialCommunityIcons name="steering" size={22} color={activeTab === 'dashboard' ? theme.colors.primary : theme.colors.textSecondary} />
            <Text style={[styles.tabLabel, activeTab === 'dashboard' && styles.tabLabelActive]}>Dashboard</Text>
          </TouchableOpacity>

          <TouchableOpacity 
            style={[styles.tabItem, activeTab === 'history' && styles.tabItemActive]}
            onPress={() => setActiveTab('history')}
          >
            <MaterialCommunityIcons name="history" size={22} color={activeTab === 'history' ? theme.colors.primary : theme.colors.textSecondary} />
            <Text style={[styles.tabLabel, activeTab === 'history' && styles.tabLabelActive]}>History</Text>
          </TouchableOpacity>

          <TouchableOpacity 
            style={[styles.tabItem, activeTab === 'settings' && styles.tabItemActive]}
            onPress={() => setActiveTab('settings')}
          >
            <MaterialCommunityIcons name="cog-outline" size={22} color={activeTab === 'settings' ? theme.colors.primary : theme.colors.textSecondary} />
            <Text style={[styles.tabLabel, activeTab === 'settings' && styles.tabLabelActive]}>Settings</Text>
          </TouchableOpacity>
        </View>
      )}
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SQLiteProvider databaseName="driver_safety.db" onInit={initDatabase}>
        <AppContent />
      </SQLiteProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  mainContainer: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  appHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 1,
    borderColor: theme.colors.border,
  },
  appTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  appTitle: {
    color: theme.colors.textPrimary,
    fontSize: 20,
    fontWeight: '800',
    fontFamily: theme.typography.fontFamily.sans,
    marginLeft: theme.spacing.sm,
    letterSpacing: -0.5,
  },
  sensorBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: theme.borderRadius.sm,
  },
  sensorDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  sensorBadgeText: {
    color: theme.colors.textSecondary,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  contentContainer: {
    flex: 1,
  },
  tabContent: {
    padding: theme.spacing.lg,
    paddingBottom: 40,
  },
  screenHeading: {
    color: theme.colors.textPrimary,
    fontSize: theme.typography.sizes.xxl,
    fontWeight: '900',
    marginBottom: theme.spacing.md,
  },
  welcomeContainer: {
    marginVertical: theme.spacing.lg,
  },
  welcomeTitle: {
    color: theme.colors.textPrimary,
    fontSize: 36,
    fontWeight: '800',
    letterSpacing: -1,
  },
  welcomeSubtitle: {
    color: theme.colors.textSecondary,
    fontSize: 14,
    fontWeight: '500',
    marginTop: 6,
    lineHeight: 20,
  },
  mountSelectCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: theme.spacing.md,
  },
  cardSectionTitle: {
    color: theme.colors.textPrimary,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: theme.spacing.md,
  },
  mountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  mountOption: {
    flex: 1,
    flexDirection: 'column',
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingVertical: theme.spacing.md,
    borderRadius: theme.borderRadius.sm,
    alignItems: 'center',
    marginHorizontal: 4,
  },
  mountOptionActive: {
    borderColor: theme.colors.primary,
    backgroundColor: 'rgba(59, 130, 246, 0.1)',
  },
  mountText: {
    color: theme.colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
    marginTop: 6,
  },
  mountTextActive: {
    color: theme.colors.primary,
  },
  statsCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: theme.spacing.xl,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: theme.spacing.xs,
  },
  statColumn: {
    alignItems: 'center',
  },
  statLabel: {
    fontSize: 9,
    color: theme.colors.textSecondary,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  statValue: {
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.textPrimary,
    marginTop: 4,
  },
  statUnit: {
    fontSize: 10,
    fontWeight: '400',
    color: theme.colors.textSecondary,
  },
  startDriveBtn: {
    backgroundColor: theme.colors.primary,
    borderRadius: theme.borderRadius.lg,
    paddingVertical: theme.spacing.lg,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginVertical: theme.spacing.md,
  },
  startDriveBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    marginLeft: 8,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: theme.colors.card,
    borderTopWidth: 1,
    borderColor: theme.colors.border,
    height: 60,
  },
  tabItem: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    opacity: 0.6,
  },
  tabItemActive: {
    opacity: 1,
  },
  tabLabel: {
    color: theme.colors.textSecondary,
    fontSize: 10,
    fontWeight: '600',
    marginTop: 4,
  },
  tabLabelActive: {
    color: theme.colors.primary,
  },
  
  // DRIVING MODE STYLESETS
  drivingModalContainer: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  drivingScrollContent: {
    padding: theme.spacing.lg,
    paddingBottom: 60,
  },
  alertBanner: {
    position: 'absolute',
    top: 16,
    left: theme.spacing.lg,
    right: theme.spacing.lg,
    zIndex: 9999,
    borderRadius: theme.borderRadius.md,
    flexDirection: 'row',
    paddingVertical: 12,
    paddingHorizontal: theme.spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 8,
  },
  alertBannerText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 12,
    marginLeft: 8,
    flex: 1,
    textAlign: 'center',
  },
  gaugeSection: {
    alignItems: 'center',
    marginVertical: theme.spacing.lg,
  },
  calibratingContainer: {
    width: 220,
    height: 220,
    borderRadius: 110,
    borderWidth: 2,
    borderColor: theme.colors.primary,
    borderStyle: 'dashed',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.md,
  },
  calibratingTitle: {
    color: theme.colors.textPrimary,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 6,
  },
  calibratingSubtitle: {
    color: theme.colors.textSecondary,
    fontSize: 10,
    textAlign: 'center',
  },
  metricsGrid: {
    marginBottom: theme.spacing.md,
  },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: theme.spacing.xs,
  },
  liveMap: {
    height: 180,
    marginVertical: theme.spacing.md,
  },
  endDriveBtn: {
    backgroundColor: theme.colors.danger,
    borderRadius: theme.borderRadius.lg,
    paddingVertical: theme.spacing.lg,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: theme.spacing.xl,
  },
  endDriveBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    marginLeft: 8,
  },
  
  // MOCK EVENT PANEL
  mockPanelContainer: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: theme.spacing.lg,
  },
  mockPanelTitle: {
    fontSize: 9,
    color: theme.colors.textSecondary,
    fontWeight: '800',
    letterSpacing: 1,
    textAlign: 'center',
    marginBottom: theme.spacing.sm,
  },
  mockBtnRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  mockBtn: {
    flex: 1,
    backgroundColor: '#0F172A',
    borderWidth: 0.5,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.sm,
    paddingVertical: 8,
    marginHorizontal: 3,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  mockBtnText: {
    color: theme.colors.textPrimary,
    fontSize: 10,
    fontWeight: '600',
    marginLeft: 4,
  },

  // REALTIME EVENTS TICKER
  realTimeEventWell: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.md,
    marginTop: theme.spacing.md,
  },
  eventWellTitle: {
    fontSize: 11,
    color: theme.colors.textSecondary,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: theme.spacing.sm,
  },
  liveEventItem: {
    flexDirection: 'row',
    borderBottomWidth: 0.5,
    borderColor: theme.colors.border,
    paddingVertical: 8,
    alignItems: 'center',
  },
  liveEventTextContainer: {
    flex: 1,
    marginLeft: 8,
  },
  liveEventTitle: {
    color: theme.colors.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  liveEventDesc: {
    color: theme.colors.textSecondary,
    fontSize: 10,
  },
  liveEventTime: {
    color: theme.colors.textSecondary,
    fontSize: 9,
    fontWeight: '500',
  },

  // SUMMARY VIEW
  summaryModalContainer: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  summaryScrollContent: {
    padding: theme.spacing.lg,
    paddingBottom: 60,
  },
  summaryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 1,
    borderColor: theme.colors.border,
  },
  summaryHeaderTitle: {
    color: theme.colors.textPrimary,
    fontSize: 18,
    fontWeight: '800',
  },
  closeSummaryBtn: {
    padding: 4,
  },
  summaryScoreCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.xl,
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  scoreRowLarge: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  scoreNumber: {
    fontSize: 64,
    fontWeight: '900',
    color: theme.colors.textPrimary,
  },
  ratingBadge: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderWidth: 1,
    borderColor: theme.colors.success,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.borderRadius.full,
    marginLeft: 12,
  },
  ratingBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.success,
    textTransform: 'uppercase',
  },
  scoreLabel: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  summaryBreakdownCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  breakdownItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 0.5,
    borderColor: theme.colors.border,
  },
  breakdownItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  breakdownLabel: {
    color: theme.colors.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  breakdownCount: {
    color: theme.colors.textPrimary,
    fontSize: 13,
    fontWeight: '800',
  },
  perfectDriveContainer: {
    alignItems: 'center',
    paddingVertical: theme.spacing.lg,
  },
  perfectDriveTitle: {
    color: theme.colors.success,
    fontSize: 16,
    fontWeight: '800',
    marginTop: 8,
  },
  perfectDriveText: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 4,
  },
  aiFeedbackCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.lg,
  },
  aiFeedbackHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing.sm,
  },
  aiFeedbackTitle: {
    color: theme.colors.textPrimary,
    fontSize: 13,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginLeft: 6,
  },
  aiFeedbackContent: {
    color: theme.colors.textPrimary,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    fontStyle: 'italic',
  },
  aiLoadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
  },
  aiFeedbackText: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    marginLeft: 8,
    fontWeight: '500',
  },
  mapHeading: {
    color: theme.colors.textPrimary,
    fontSize: 14,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: theme.spacing.xs,
  },
  summaryMap: {
    height: 220,
    marginBottom: theme.spacing.lg,
  },
  timelineCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.md,
  },
  timelineItem: {
    flexDirection: 'row',
    paddingBottom: 16,
  },
  timelinePoint: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: theme.colors.primary,
    marginTop: 5,
    marginRight: 12,
  },
  timelineContent: {
    flex: 1,
  },
  timelineTime: {
    color: theme.colors.primary,
    fontSize: 10,
    fontWeight: '700',
  },
  timelineTitle: {
    color: theme.colors.textPrimary,
    fontSize: 13,
    fontWeight: '800',
    marginTop: 2,
  },
  timelineDesc: {
    color: theme.colors.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },

  // HISTORY TAB STYLESETS
  emptyHistoryContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 200,
  },
  emptyText: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    marginTop: theme.spacing.sm,
    fontWeight: '500',
  },
  chartWell: {
    backgroundColor: theme.colors.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    alignItems: 'center',
    marginBottom: theme.spacing.lg,
  },
  chartTitle: {
    fontSize: 11,
    color: theme.colors.textSecondary,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  historyList: {
    marginTop: theme.spacing.sm,
  },
  historyItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: theme.colors.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.sm,
  },
  historyItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  scoreBadgeCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0F172A',
  },
  scoreBadgeTextSmall: {
    fontSize: 14,
    fontWeight: '900',
    color: theme.colors.textPrimary,
  },
  historyDate: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.textPrimary,
  },
  historySub: {
    fontSize: 11,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  historyItemRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  deleteHistoryBtn: {
    padding: 8,
    marginRight: 6,
  },
  clearAllBtn: {
    borderWidth: 1,
    borderColor: theme.colors.danger,
    borderRadius: theme.borderRadius.md,
    paddingVertical: theme.spacing.md,
    alignItems: 'center',
    marginTop: theme.spacing.lg,
  },
  clearAllBtnText: {
    color: theme.colors.danger,
    fontWeight: '700',
    fontSize: 13,
  },

  // SETTINGS TAB STYLESETS
  settingsGroup: {
    backgroundColor: theme.colors.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.lg,
  },
  settingsGroupTitle: {
    fontSize: 13,
    color: theme.colors.textPrimary,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: theme.spacing.md,
  },
  inputLabel: {
    fontSize: 9,
    color: theme.colors.textSecondary,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginTop: theme.spacing.md,
    marginBottom: 6,
  },
  providerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  providerBtn: {
    flex: 1,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.sm,
    paddingVertical: 10,
    alignItems: 'center',
    marginHorizontal: 3,
  },
  providerBtnActive: {
    borderColor: theme.colors.primary,
    backgroundColor: 'rgba(59, 130, 246, 0.1)',
  },
  providerBtnText: {
    color: theme.colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  providerBtnTextActive: {
    color: theme.colors.primary,
  },
  apiKeyInput: {
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.sm,
    color: theme.colors.textPrimary,
    padding: 10,
    fontSize: 13,
  },
  modelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  modelBtn: {
    flex: 1,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.sm,
    paddingVertical: 10,
    alignItems: 'center',
    marginHorizontal: 3,
  },
  modelBtnActive: {
    borderColor: theme.colors.primary,
    backgroundColor: 'rgba(59, 130, 246, 0.1)',
  },
  modelBtnText: {
    color: theme.colors.textPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
  saveSettingsBtn: {
    backgroundColor: theme.colors.primary,
    borderRadius: theme.borderRadius.md,
    paddingVertical: theme.spacing.lg,
    alignItems: 'center',
  },
  saveSettingsBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
});
