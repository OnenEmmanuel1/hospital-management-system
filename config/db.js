require('dotenv').config();
const mysql = require('mysql2/promise');

const dbConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD !== undefined ? process.env.DB_PASSWORD : '',
  database: process.env.DB_NAME || 'refertrack',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
};

console.log(`Connecting to database at ${dbConfig.host} (User: ${dbConfig.user}, Database: ${dbConfig.database})`);

const pool = mysql.createPool(dbConfig);

// Helper function to test database connection on start
async function testConnection() {
  try {
    const connection = await pool.getConnection();
    console.log('Database connected successfully.');
    connection.release();
  } catch (error) {
    console.error('Database connection failed:', error.message);
  }
}

testConnection();

module.exports = pool;
