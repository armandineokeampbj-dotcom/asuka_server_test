#!/usr/bin/env node

/**
 * MongoDB Connection Test Script
 * Tests primary and fallback MongoDB connections with detailed diagnostics
 * Usage: npx ts-node test-mongodb.ts
 */

import dns from 'dns';
import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

// Configure DNS to use Google public DNS servers (8.8.8.8, 8.8.4.4)
// This bypasses local DNS issues with MongoDB Atlas SRV records
dns.setServers(['8.8.8.8', '8.8.4.4']);
dns.setDefaultResultOrder('ipv4first');

const PRIMARY_URI = process.env.MONGODB_URI;
const FALLBACK_URI = process.env.MONGODB_FALLBACK_URI;

const MONGOOSE_OPTIONS = {
  serverSelectionTimeoutMS: 30000,      // Increased from 15s to 30s for DNS resolution
  socketTimeoutMS: 60000,               // Increased from 45s to 60s
  connectTimeoutMS: 30000,              // Add explicit connect timeout
  family: 4,                            // IPv4 only (faster than IPv4+IPv6)
  retryWrites: true,
  w: 'majority',
  maxPoolSize: 10,
  minPoolSize: 5,
  // Remove explicit authMechanism and authSource - let Mongoose/MongoDB handle it
} as const;

interface TestResult {
  uri: string;
  type: 'primary' | 'fallback';
  success: boolean;
  error?: string;
  errorType?: string;
  duration: number;
  server?: string;
  database?: string;
}

const results: TestResult[] = [];

/**
 * Validate URI format and structure
 */
function validateURI(uri: string): { valid: boolean; message: string } {
  if (!uri) return { valid: false, message: 'URI is empty' };

  const hasProtocol = uri.startsWith('mongodb://') || uri.startsWith('mongodb+srv://');
  if (!hasProtocol) {
    return { valid: false, message: 'Invalid protocol - must be mongodb:// or mongodb+srv://' };
  }

  const hasDatabase = /\/[\w-]+(\?|$)/.test(uri) || /\/[\w-]+$/.test(uri);
  if (!hasDatabase) {
    return { valid: false, message: 'Missing database name in URI (e.g., /asuka_db)' };
  }

  return { valid: true, message: 'URI format valid' };
}

/**
 * Test DNS resolution for SRV record
 */
async function testDNS(uri: string): Promise<{ success: boolean; message: string }> {
  if (uri.startsWith('mongodb+srv://')) {
    try {
      const hostname = uri.match(/mongodb\+srv:\/\/(?:[^@]+@)?([^/]+)/)?.[1];
      if (!hostname) return { success: false, message: 'Could not extract hostname' };

      console.log(`   📡 Resolving SRV: _mongodb._tcp.${hostname}`);
      
      await new Promise<void>((resolve, reject) => {
        dns.resolveSrv(`_mongodb._tcp.${hostname}`, (err, records) => {
          if (err) reject(err);
          else {
            console.log(`   ✅ SRV resolved: ${records.length} records found`);
            resolve();
          }
        });
      });

      return { success: true, message: 'DNS SRV resolution successful' };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return { success: false, message: `DNS SRV failed: ${msg}` };
    }
  }

  return { success: true, message: 'Direct connection (no SRV)' };
}

/**
 * Test connection to MongoDB
 */
async function testConnection(uri: string, type: 'primary' | 'fallback'): Promise<TestResult> {
  const startTime = Date.now();
  const maskedUri = uri.substring(0, 50) + '...';

  console.log(`\n🧪 Testing ${type === 'primary' ? 'PRIMARY' : 'FALLBACK'} connection...`);
  console.log(`   URI: ${maskedUri}`);

  // Step 1: Validate URI
  const validation = validateURI(uri);
  if (!validation.valid) {
    return {
      uri: maskedUri,
      type,
      success: false,
      error: validation.message,
      errorType: 'INVALID_URI',
      duration: Date.now() - startTime,
    };
  }
  console.log(`   ✅ URI format valid`);

  // Step 2: Test DNS (if SRV)
  const dnsTest = await testDNS(uri);
  if (!dnsTest.success) {
    return {
      uri: maskedUri,
      type,
      success: false,
      error: dnsTest.message,
      errorType: 'DNS_ERROR',
      duration: Date.now() - startTime,
    };
  }
  console.log(`   ✅ ${dnsTest.message}`);

  // Step 3: Connect to MongoDB
  try {
    console.log(`   🔗 Connecting to MongoDB...`);
    await mongoose.connect(uri, MONGOOSE_OPTIONS);

    const server = mongoose.connection.host || 'unknown';
    const database = mongoose.connection.db?.databaseName || 'unknown';
    const duration = Date.now() - startTime;

    console.log(`   ✅ Connection successful!`);
    console.log(`   📊 Server: ${server}`);
    console.log(`   📊 Database: ${database}`);
    console.log(`   ⏱️  Duration: ${duration}ms`);

    await mongoose.disconnect();

    return {
      uri: maskedUri,
      type,
      success: true,
      duration,
      server,
      database,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    let errorType = 'UNKNOWN';

    if (msg.includes('querySrv')) errorType = 'DNS_SRV_ERROR';
    else if (msg.includes('ENOTFOUND')) errorType = 'DNS_LOOKUP_ERROR';
    else if (msg.includes('ECONNREFUSED')) errorType = 'CONNECTION_REFUSED';
    else if (msg.includes('authentication')) errorType = 'AUTH_ERROR';
    else if (msg.includes('ETIMEDOUT') || msg.includes('timeout')) errorType = 'TIMEOUT_ERROR';

    const duration = Date.now() - startTime;
    console.log(`   ❌ Connection failed: ${errorType}`);
    console.log(`   💬 ${msg.substring(0, 100)}`);

    return {
      uri: maskedUri,
      type,
      success: false,
      error: msg,
      errorType,
      duration,
    };
  }
}

/**
 * Main test runner
 */
async function runTests(): Promise<void> {
  console.log('═══════════════════════════════════════════════════════════');
  console.log('  🔗 MongoDB Connection Diagnostic Tool');
  console.log('═══════════════════════════════════════════════════════════');

  // Verify environment
  console.log('\n📋 Environment Check:');
  console.log(`   NODE_ENV: ${process.env.NODE_ENV || 'development'}`);
  console.log(`   Node.js: ${process.version}`);
  console.log(`   Primary URI: ${PRIMARY_URI ? '✅ Set' : '❌ Not set'}`);
  console.log(`   Fallback URI: ${FALLBACK_URI ? '✅ Set' : '❌ Not set'}`);

  if (!PRIMARY_URI) {
    console.error('\n❌ MONGODB_URI is not set in .env file');
    process.exit(1);
  }

  // Run tests
  console.log('\n═══════════════════════════════════════════════════════════');
  console.log('  Starting connection tests...');
  console.log('═══════════════════════════════════════════════════════════');

  // Test primary
  results.push(await testConnection(PRIMARY_URI, 'primary'));

  // Test fallback if available
  if (FALLBACK_URI) {
    results.push(await testConnection(FALLBACK_URI, 'fallback'));
  }

  // Summary
  console.log('\n═══════════════════════════════════════════════════════════');
  console.log('  📊 Test Results Summary');
  console.log('═══════════════════════════════════════════════════════════');

  const successful = results.filter(r => r.success);
  const failed = results.filter(r => !r.success);

  console.log(`\n✅ Successful: ${successful.length}/${results.length}`);
  successful.forEach(r => {
    console.log(`   • ${r.type.toUpperCase()}: ${r.server} → ${r.database} (${r.duration}ms)`);
  });

  if (failed.length > 0) {
    console.log(`\n❌ Failed: ${failed.length}/${results.length}`);
    failed.forEach(r => {
      console.log(`   • ${r.type.toUpperCase()}: [${r.errorType}]`);
      console.log(`     ${r.error}`);
    });
  }

  // Recommendations
  console.log('\n═══════════════════════════════════════════════════════════');
  if (successful.length > 0) {
    console.log('  ✨ Status: Ready for production');
  } else {
    console.log('  ⚠️  Status: Connection issues detected');
    console.log('\n💡 Recommendations:');
    
    const dnsErrors = failed.some(r => r.errorType?.includes('DNS'));
    const authErrors = failed.some(r => r.errorType === 'AUTH_ERROR');
    const connErrors = failed.some(r => r.errorType === 'CONNECTION_REFUSED');

    if (dnsErrors) {
      console.log('   • DNS SRV Resolution Failed:');
      console.log('     - Check ISP DNS settings');
      console.log('     - Try adding MONGODB_FALLBACK_URI with direct IPs');
    }
    if (authErrors) {
      console.log('   • Authentication Failed:');
      console.log('     - Verify username/password in URI');
      console.log('     - Check special characters are URL-encoded');
    }
    if (connErrors) {
      console.log('   • Connection Refused:');
      console.log('     - Verify IP is whitelisted in MongoDB Atlas');
      console.log('     - Check cluster is in the correct region');
    }
  }

  console.log('\n═══════════════════════════════════════════════════════════\n');

  process.exit(successful.length > 0 ? 0 : 1);
}

// Run tests
runTests().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});
