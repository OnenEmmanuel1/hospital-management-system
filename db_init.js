require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

async function initializeDatabase() {
  console.log('Starting ReferTrack database initialization...');
  
  const host = process.env.DB_HOST || '127.0.0.1';
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASSWORD !== undefined ? process.env.DB_PASSWORD : '';
  const dbName = process.env.DB_NAME || 'refertrack';

  let connection;
  try {
    connection = await mysql.createConnection({
      host,
      user,
      password,
      multipleStatements: true // Allow multi-statement execution
    });

    console.log(`Connected to MySQL server at ${host} (User: ${user}). Target DB: ${dbName}`);

    // 1. Read and execute schema.sql
    console.log('Reading schema.sql...');
    let schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    schemaSql = schemaSql
      .replace(/CREATE DATABASE IF NOT EXISTS refertrack/gi, `CREATE DATABASE IF NOT EXISTS \`${dbName}\``)
      .replace(/USE refertrack;/gi, `USE \`${dbName}\`;`);
    
    await connection.query(schemaSql);
    console.log('Schema tables created successfully.');

    // 2. Read and execute seed.sql
    console.log('Reading seed.sql...');
    let seedSql = fs.readFileSync(path.join(__dirname, 'seed.sql'), 'utf8');
    seedSql = seedSql.replace(/USE refertrack;/gi, `USE \`${dbName}\`;`);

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
