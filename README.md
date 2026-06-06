# TelemetryDrive 🚗🛡️
### Driver Behavior Analysis & Safety Scoring Mobile App

TelemetryDrive is a premium, high-performance React Native mobile application built on **Expo SDK 55** that leverages on-device sensors (accelerometer, gyroscope, and GPS) to analyze driving behavior in real-time. The application detects unsafe maneuvers, calculates a dynamic safety score, provides interactive route replay mapping, and delivers personalized driving coaching feedback powered by external AI (Gemini/OpenAI).

---

## 🛠️ Technology Stack

*   **Framework**: React Native (Expo SDK 55)
*   **Database**: Expo SQLite (Local database persistence for sessions and event logs)
*   **Sensors Integration**: `expo-sensors` (DeviceMotion, Accelerometer, Gyroscope) & `expo-location` (GPS telemetry)
*   **Aesthetics**: Custom Slate-Dark theme (Slate background `#0B0F19`, Emerald green `#10B981` success anchors, **no purple** as a brand base)
*   **Data Visualization**: `react-native-svg` (Custom circular score gauge, real-time wave graph overlays, historical trend charts)
*   **Maps & Routing**: `react-native-maps` (Interactive route replay and color-coded event pinpoints)
*   **Utility & Cache**: `@react-native-async-storage/async-storage` (Secure key configurations) & `expo-keep-awake` (Prevents screen locking during drive)

---

## 📡 Sensors Integrated

1.  **DeviceMotion**: Used as a sensor-fusion coordinate system to capture linear acceleration (excluding gravity) and orientation changes.
2.  **Accelerometer**: Measures G-force acceleration vectors ($m/s^2$) across X, Y, and Z planes.
3.  **Gyroscope**: Captures angular rotation rates ($rad/s$) to analyze turns and phone handling rotation.
4.  **GPS (Location)**: Measures vehicle velocity (speed), logs path coordinates, tracks distance, and validates movement.

---

## 📐 Auto-Calibration & Vector Math

To resolve the device's coordinate frame relative to the car's movement regardless of phone mount angles, TelemetryDrive runs an **Auto-Calibration** phase when a drive starts:

1.  **Gravity Vector ($\vec{g}$)**: The gravity vector is established by averaging `accelerationIncludingGravity` over a stable 2-second buffer, extracting the unit vector $\hat{v}_{down} = \vec{g} / ||\vec{g}||$.
2.  **Horizontal Projection**: Any linear acceleration $\vec{a}$ has vertical slope removed to isolate the horizontal road plane:
    $$a_{vert} = \vec{a} \cdot \hat{v}_{down}$$
    $$\vec{a}_{horiz} = \vec{a} - a_{vert} \hat{v}_{down}$$
3.  **Vehicle Axes Alignment**:
    *   *Dashboard Mount*: The phone's local vertical Y-axis is projected onto the horizontal plane to resolve the longitudinal forward axis $\hat{v}_{fwd}$ (orthogonalized so that deceleration points backward and acceleration forward).
    *   *Flat on Console*: The phone's local Y-axis aligns with the vehicle's forward direction: $\hat{v}_{fwd} = (0, 1, 0)$.
    *   *Lateral Axis*: Computed using the cross product: $\hat{v}_{lat} = \hat{v}_{fwd} \times \hat{v}_{down}$.

---

## 🚨 Event Detection Strategy & Thresholds

TelemetryDrive implements a real-time state machine parsing the G-force vectors ($1\text{g} = 9.80665\text{ m/s}^2$) and rotation parameters:

| Telematics Event | Primary Sensor(s) | Detection Condition / Math | Threshold Value | Score Deduction |
| :--- | :--- | :--- | :--- | :--- |
| **Harsh Braking** | DeviceMotion | Longitudinal acceleration along $-\hat{v}_{fwd}$ sustained for $\ge 0.8\text{ s}$ | $\le -0.32\text{g}$ ($-3.14\text{ m/s}^2$) | **-5** |
| **Harsh Acceleration** | DeviceMotion | Longitudinal acceleration along $+\hat{v}_{fwd}$ sustained for $\ge 1.0\text{ s}$ | $\ge 0.26\text{g}$ ($2.55\text{ m/s}^2$) | **-5** |
| **Sharp Turn** | DeviceMotion & Gyro | Lateral acceleration along $\hat{v}_{lat}$ AND Yaw rate around $\hat{v}_{down}$ sustained for $\ge 1.0\text{ s}$ | $a_{lat} \ge 0.30\text{g}$ AND $\omega_{yaw} \ge 0.40\text{ rad/s}$ | **-3** |
| **Aggressive Steering / Swerve** | DeviceMotion & Gyro | Sudden jerk change in lateral force or high angular acceleration in yaw | $da_{lat}/dt \ge 6.0\text{ m/s}^3$ OR $d\omega_{yaw}/dt \ge 1.0\text{ rad/s}^2$ | **-3** |
| **Excessive Device Movement** | DeviceMotion | High-frequency variance in linear acceleration (sliding/rattling) | $\text{Variance}(||\vec{a}||) \ge 12.0\text{ (m/s}^2)^2$ over $1.5\text{s}$ window | **-2** |
| **Phone Handling** | DeviceMotion & Gyro | Large angular speed and tilt angle change while vehicle is actively moving | $||\vec{\omega}|| \ge 0.7\text{ rad/s}$ AND $\Delta\text{Pitch/Roll} \ge 12.6^\circ$ when speed $> 5\text{ km/h}$ | **-10** |

---

## 💯 Driving Score & Safety Ratings

All drives start with a perfect score of **100**. Deductions are applied dynamically as events trigger, bounded to a minimum score of 0.

*   🌟 **Excellent (95–100)**: Exceptionally safe, smooth driving. Fuel-efficient.
*   👍 **Good (85–94)**: Muted infractions. Minor adjustments recommended.
*   ⚠️ **Moderate (70–84)**: Frequent harsh braking or sharp turns. Needs coaching.
*   🚨 **High Risk (0–69)**: Dangerous maneuvers or phone handling. High accident risk.

---

## 📲 How to Run Locally

### Prerequisites
*   Node.js (v18+)
*   NPM or Yarn
*   Expo Go app installed on your physical iOS or Android device

### Setup Steps
1.  Clone the repository and enter the project folder:
    ```bash
    cd driver-sensor
    ```
2.  Install dependencies:
    ```bash
    npm install
    ```
3.  Start the Expo dev server:
    ```bash
    npx expo start
    ```
4.  Open the Expo Go app on your phone, scan the QR code displayed in your terminal, and begin driving!

---

## 💡 Key Assumptions Made
1.  **Mount Orientation**: The phone is assumed to remain in a stable position (either upright in a dashboard phone holder or lying flat on its back in the center console) for the duration of the drive. Sudden shifts of the mount itself are isolated as "Excessive Device Movement".
2.  **GPS Signal**: Distance calculation assumes an active GPS lock. If GPS is weak or lost, the app relies on accelerometer integrations for speed approximations and indicates standby mode.
3.  **Phone Handling Movement**: Phone usage checks are suppressed when the vehicle speed is $< 5\text{ km/h}$ to prevent penalizing drivers who adjust their navigation while safely stopped or parked.
