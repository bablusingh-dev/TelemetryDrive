import React from 'react';
import { StyleSheet, View, Text, ActivityIndicator } from 'react-native';
import { WebView } from 'react-native-webview';
import { theme } from '../styles/theme';

const getHTML = (coords, events) => {
  const coordsJSON = JSON.stringify(coords);
  const eventsJSON = JSON.stringify(events);
  
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
      <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
      <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
      <style>
        html, body, #map {
          width: 100%;
          height: 100%;
          margin: 0;
          padding: 0;
          background-color: #0B0F19;
        }
        /* Custom styles for pins */
        .pin {
          width: 24px;
          height: 24px;
          border-radius: 12px;
          border: 2px solid white;
          color: white;
          font-weight: bold;
          font-size: 10px;
          display: flex;
          justify-content: center;
          align-items: center;
          box-shadow: 0 2px 4px rgba(0,0,0,0.5);
        }
        .pin-start { background-color: #10B981; }
        .pin-end { background-color: #3B82F6; }
        
        .pin-event {
          width: 28px;
          height: 28px;
          border-radius: 14px;
          border: 1.5px solid white;
          display: flex;
          justify-content: center;
          align-items: center;
          font-size: 14px;
          box-shadow: 0 2px 4px rgba(0,0,0,0.5);
        }
        .pulse-dot {
          width: 8px;
          height: 8px;
          border-radius: 4px;
          background-color: white;
        }
      </style>
    </head>
    <body>
      <div id="map"></div>
      <script>
        const coords = ${coordsJSON};
        const events = ${eventsJSON};

        const map = L.map('map', { 
          zoomControl: false,
          attributionControl: false 
        });

        // Load CartoDB Dark Matter tiles (100% free, keyless, dark theme basemap)
        L.tileLayer('https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png', {
          maxZoom: 19
        }).addTo(map);

        if (coords && coords.length > 0) {
          const latlngs = coords.map(c => [c.latitude, c.longitude]);
          
          // Draw Polyline (Vehicle Path)
          const polyline = L.polyline(latlngs, {
            color: '#3B82F6',
            weight: 4,
            opacity: 0.8
          }).addTo(map);

          // Fit map to polyline
          map.fitBounds(polyline.getBounds(), { padding: [25, 25] });

          // Start Marker
          const start = latlngs[0];
          L.marker(start, {
            icon: L.divIcon({
              className: '',
              html: '<div class="pin pin-start">A</div>',
              iconSize: [24, 24],
              iconAnchor: [12, 12]
            })
          }).addTo(map).bindPopup('Start point');

          // Current/End Location Marker
          const end = latlngs[latlngs.length - 1];
          L.marker(end, {
            icon: L.divIcon({
              className: '',
              html: '<div class="pin pin-end"><div class="pulse-dot"></div></div>',
              iconSize: [24, 24],
              iconAnchor: [12, 12]
            })
          }).addTo(map).bindPopup('Current location');

          // Events Markers
          const colors = {
            'Harsh Brake': '#EF4444',
            'Harsh Acceleration': '#F97316',
            'Sharp Turn': '#F59E0B',
            'Phone Handling': '#9333EA',
            'Aggressive Steering': '#3B82F6',
            'Excessive Device Movement': '#94A3B8'
          };

          const emojis = {
            'Harsh Brake': '⚠️',
            'Harsh Acceleration': '⚡',
            'Sharp Turn': '↩️',
            'Phone Handling': '📱',
            'Aggressive Steering': '📳',
            'Excessive Device Movement': '🛑'
          };

          events.forEach(e => {
            if (e.latitude && e.longitude) {
              const color = colors[e.type] || '#3B82F6';
              const emoji = emojis[e.type] || '⚠️';
              
              L.marker([e.latitude, e.longitude], {
                icon: L.divIcon({
                  className: '',
                  html: '<div class="pin-event" style="background-color: ' + color + ';">' + emoji + '</div>',
                  iconSize: [28, 28],
                  iconAnchor: [14, 14]
                })
              }).addTo(map).bindPopup('<b>' + e.type + '</b><br>' + e.description);
            }
          });
        }
      </script>
    </body>
    </html>
  `;
};

export function DrivingMap({ routeCoords = [], events = [], style }) {
  if (routeCoords.length === 0) {
    return (
      <View style={[styles.fallbackContainer, style]}>
        <ActivityIndicator size="small" color={theme.colors.primary} />
        <Text style={styles.fallbackText}>Waiting for GPS signal...</Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, style]}>
      <WebView
        originWhitelist={['*']}
        source={{ html: getHTML(routeCoords, events) }}
        style={styles.map}
        backgroundColor="#0B0F19"
        domStorageEnabled={true}
        javaScriptEnabled={true}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: theme.borderRadius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  map: {
    flex: 1,
  },
  fallbackContainer: {
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: '#0F172A',
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 180,
  },
  fallbackText: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    marginTop: theme.spacing.sm,
    fontWeight: '500',
  },
});
