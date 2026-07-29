const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

async function initializeDatabase() {
  console.log('Starting ReferTrack database initialization...');
  
  let connection;
  try {
    connection = await mysql.createConnection({
      host: '127.0.0.1',
      user: 'root',
      password: '',
      multipleStatements: true // Allow multi-statement execution
    });

    console.log('Connected to MySQL server.');

    // 1. Read and execute schema.sql
    console.log('Reading schema.sql...');
    const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await connection.query(schemaSql);
    console.log('Schema tables created successfully.');

    // 2. Read and execute seed.sql
    console.log('Reading seed.sql...');
    const seedSql = fs.readFileSync(path.join(__dirname, 'seed.sql'), 'utf8');
    await connection.query(seedSql);
    console.log('Seed data imported successfully.');

    console.log('Database initialization completed successfully!');
  } catch (error) {
    console.error('Database initialization failed:', error.message);
  } finally {
    if (connection) {
      await connection.end();
    }
  }
}

initializeDatabase();
