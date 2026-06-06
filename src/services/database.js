import * as SQLite from 'expo-sqlite';

/**
 * Initializes the SQLite database schema if it doesn't already exist.
 * This function will be passed to SQLiteProvider's onInit prop.
 * @param {SQLite.SQLiteDatabase} db 
 */
export async function initDatabase(db) {
  try {
    // Enable foreign key support
    await db.execAsync('PRAGMA foreign_keys = ON;');
    
    // Create drives table
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS drives (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        start_time INTEGER NOT NULL,
        end_time INTEGER NOT NULL,
        score INTEGER NOT NULL,
        rating TEXT NOT NULL,
        distance REAL NOT NULL,
        duration INTEGER NOT NULL,
        avg_speed REAL NOT NULL,
        max_g REAL NOT NULL,
        route_coords TEXT NOT NULL,
        ai_feedback TEXT
      );
    `);

    // Create events table
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        drive_id INTEGER NOT NULL,
        timestamp INTEGER NOT NULL,
        type TEXT NOT NULL,
        severity TEXT NOT NULL,
        latitude REAL,
        longitude REAL,
        g_force REAL,
        description TEXT NOT NULL,
        FOREIGN KEY (drive_id) REFERENCES drives (id) ON DELETE CASCADE
      );
    `);
    
    console.log('Database tables initialized successfully');
  } catch (error) {
    console.error('Error initializing database tables:', error);
    throw error;
  }
}

/**
 * Saves a completed driving session along with all detected events.
 * @param {SQLite.SQLiteDatabase} db 
 * @param {Object} drive 
 * @returns {Promise<number>} The ID of the inserted drive
 */
export async function saveDrive(db, drive) {
  const {
    startTime,
    endTime,
    score,
    rating,
    distance,
    duration,
    avgSpeed,
    maxG,
    routeCoords,
    aiFeedback = null,
    events = []
  } = drive;

  try {
    // Insert the drive row
    const result = await db.runAsync(
      `INSERT INTO drives (
        start_time, end_time, score, rating, distance, duration, avg_speed, max_g, route_coords, ai_feedback
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        startTime,
        endTime,
        score,
        rating,
        distance,
        duration,
        avgSpeed,
        maxG,
        JSON.stringify(routeCoords),
        aiFeedback
      ]
    );

    const driveId = result.lastInsertRowId;

    // Insert all events associated with this drive
    for (const event of events) {
      await db.runAsync(
        `INSERT INTO events (
          drive_id, timestamp, type, severity, latitude, longitude, g_force, description
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          driveId,
          event.timestamp,
          event.type,
          event.severity,
          event.latitude || null,
          event.longitude || null,
          event.gForce || 0,
          event.description
        ]
      );
    }

    console.log(`Saved drive #${driveId} with ${events.length} events.`);
    return driveId;
  } catch (error) {
    console.error('Error saving drive session:', error);
    throw error;
  }
}

/**
 * Retrieves all driving sessions.
 * @param {SQLite.SQLiteDatabase} db 
 * @returns {Promise<Array>}
 */
export async function getAllDrives(db) {
  try {
    const rows = await db.getAllAsync('SELECT * FROM drives ORDER BY start_time DESC');
    return rows.map(row => ({
      ...row,
      route_coords: JSON.parse(row.route_coords)
    }));
  } catch (error) {
    console.error('Error fetching drives:', error);
    return [];
  }
}

/**
 * Retrieves details for a specific drive, including its events.
 * @param {SQLite.SQLiteDatabase} db 
 * @param {number} driveId 
 * @returns {Promise<Object|null>}
 */
export async function getDriveDetails(db, driveId) {
  try {
    const drive = await db.getFirstAsync('SELECT * FROM drives WHERE id = ?', [driveId]);
    if (!drive) return null;

    const events = await db.getAllAsync('SELECT * FROM events WHERE drive_id = ? ORDER BY timestamp ASC', [driveId]);
    
    return {
      ...drive,
      route_coords: JSON.parse(drive.route_coords),
      events
    };
  } catch (error) {
    console.error(`Error fetching details for drive #${driveId}:`, error);
    throw error;
  }
}

/**
 * Deletes a driving session (cascade deletes associated events).
 * @param {SQLite.SQLiteDatabase} db 
 * @param {number} driveId 
 */
export async function deleteDrive(db, driveId) {
  try {
    await db.runAsync('DELETE FROM drives WHERE id = ?', [driveId]);
    console.log(`Deleted drive #${driveId}`);
  } catch (error) {
    console.error(`Error deleting drive #${driveId}:`, error);
    throw error;
  }
}

/**
 * Updates AI feedback for a drive after it is retrieved asynchronously.
 * @param {SQLite.SQLiteDatabase} db 
 * @param {number} driveId 
 * @param {string} feedback 
 */
export async function updateDriveFeedback(db, driveId, feedback) {
  try {
    await db.runAsync('UPDATE drives SET ai_feedback = ? WHERE id = ?', [feedback, driveId]);
    console.log(`Updated AI feedback for drive #${driveId}`);
  } catch (error) {
    console.error(`Error updating AI feedback for drive #${driveId}:`, error);
    throw error;
  }
}

/**
 * Retrieves aggregate statistics for all driving sessions.
 * @param {SQLite.SQLiteDatabase} db 
 * @returns {Promise<Object>}
 */
export async function getLifetimeStats(db) {
  try {
    const driveCountResult = await db.getFirstAsync('SELECT COUNT(*) as count FROM drives');
    const totalDrives = driveCountResult?.count || 0;

    if (totalDrives === 0) {
      return {
        totalDrives: 0,
        totalDistance: 0,
        totalDuration: 0,
        avgScore: 0,
        avgSpeed: 0,
        maxG: 0,
        eventCounts: {}
      };
    }

    const statsResult = await db.getFirstAsync(`
      SELECT 
        SUM(distance) as totalDistance, 
        SUM(duration) as totalDuration, 
        AVG(score) as avgScore,
        AVG(avg_speed) as avgSpeed,
        MAX(max_g) as maxG
      FROM drives
    `);

    const eventRows = await db.getAllAsync(`
      SELECT type, COUNT(*) as count 
      FROM events 
      GROUP BY type
    `);

    const eventCounts = {};
    eventRows.forEach(row => {
      eventCounts[row.type] = row.count;
    });

    return {
      totalDrives,
      totalDistance: statsResult.totalDistance || 0,
      totalDuration: statsResult.totalDuration || 0,
      avgScore: Math.round(statsResult.avgScore || 0),
      avgSpeed: statsResult.avgSpeed || 0,
      maxG: statsResult.maxG || 0,
      eventCounts
    };
  } catch (error) {
    console.error('Error fetching database lifetime stats:', error);
    throw error;
  }
}

/**
 * Clears all data from the database.
 * @param {SQLite.SQLiteDatabase} db 
 */
export async function clearAllData(db) {
  try {
    await db.runAsync('DELETE FROM drives');
    console.log('All database logs cleared');
  } catch (error) {
    console.error('Error clearing database logs:', error);
    throw error;
  }
}
