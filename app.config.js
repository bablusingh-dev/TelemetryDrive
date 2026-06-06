const IS_DEV = process.env.APP_VARIANT === 'development';
const IS_PREVIEW = process.env.APP_VARIANT === 'preview';

const getUniquePackageName = (basePackage) => {
  if (IS_DEV) {
    return `${basePackage}.dev`;
  } else if (IS_PREVIEW) {
    return `${basePackage}.preview`;
  }
  return basePackage;
};

const getUniqueAppName = () => {
  if (IS_DEV) {
    return 'Driver Sensor (Dev)';
  } else if (IS_PREVIEW) {
    return 'Driver Sensor (Preview)';
  }
  return 'Driver Sensor';
};

module.exports = {
  expo: {
    name: getUniqueAppName(),
    slug: 'driver-sensor',
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'light',
    splash: {
      image: './assets/splash-icon.png',
      resizeMode: 'contain',
      backgroundColor: '#ffffff',
    },
    ios: {
      supportsTablet: true,
      infoPlist: {
        NSMotionUsageDescription:
          'This app uses motion sensors (accelerometer, gyroscope, device motion) to detect unsafe maneuvers like harsh braking, sharp turns, and phone handling.',
        NSLocationWhenInUseUsageDescription:
          'This app uses location to record your driving path, speed, and distance for safety analysis.',
        NSLocationAlwaysAndWhenInUseUsageDescription:
          'This app uses location services in the background to log your driving path during an active drive.',
        UIBackgroundModes: ['location'],
      },
    },
    android: {
      adaptiveIcon: {
        backgroundColor: '#E6F4FE',
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundImage: './assets/android-icon-background.png',
        monochromeImage: './assets/android-icon-monochrome.png',
      },
      permissions: [
        'ACCESS_COARSE_LOCATION',
        'ACCESS_FINE_LOCATION',
        'FOREGROUND_SERVICE',
      ],
      config: {
        googleMaps: {
          apiKey: 'YOUR_GOOGLE_MAPS_API_KEY_HERE',
        },
      },
      package: getUniquePackageName('com.bablusingh.driversensor'),
    },
    web: {
      favicon: './assets/favicon.png',
    },
    plugins: ['expo-sqlite'],
    extra: {
      eas: {
        projectId: 'f83be479-2718-42a5-933e-ae6faed5345a',
      },
    },
  },
};
