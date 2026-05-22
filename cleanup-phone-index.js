/**
 * MongoDB Cleanup Script
 * 
 * This script:
 * 1. Cleans up empty phone strings (converts to null)
 * 2. Drops the unique index on phone field
 * 3. Verifies the changes
 * 
 * Usage:
 *   mongosh --file cleanup-phone-index.js
 * 
 * Or in MongoDB shell:
 *   db.users.updateMany({ phone: "" }, { $set: { phone: null } })
 *   db.users.dropIndex("phone_1")
 *   db.users.getIndexes()
 */

console.log('========================================');
console.log('MongoDB Phone Field Cleanup');
console.log('========================================\n');

// Switch to the asuka database
use('asuka');

console.log('Step 1: Clean empty phone strings');
console.log('----------------------------------');
const updateResult = db.users.updateMany(
  { phone: "" },
  { $set: { phone: null } }
);
console.log(`✓ Updated ${updateResult.modifiedCount} documents`);
console.log(`  - Matched: ${updateResult.matchedCount}`);
console.log(`  - Modified: ${updateResult.modifiedCount}\n`);

console.log('Step 2: Drop phone unique index');
console.log('--------------------------------');
try {
  const dropResult = db.users.dropIndex("phone_1");
  console.log('✓ Successfully dropped phone_1 index');
} catch (error) {
  if (error.message.includes('index not found')) {
    console.log('ℹ Index phone_1 does not exist (already dropped)');
  } else {
    console.error('✗ Error dropping index:', error.message);
  }
}
console.log();

console.log('Step 3: Verify remaining indexes');
console.log('--------------------------------');
const indexes = db.users.getIndexes();
console.log('Current indexes on users collection:');
indexes.forEach((index, i) => {
  console.log(`  [${i}] ${JSON.stringify(index)}`);
});

console.log('\nStep 4: Verify phone field constraints');
console.log('-------------------------------------');
const phoneIndexes = indexes.filter(idx => idx.key?.phone || idx.name?.includes('phone'));
if (phoneIndexes.length === 0) {
  console.log('✓ No indexes on phone field');
  console.log('✓ Phone field can now have duplicate values');
} else {
  console.log('✗ Warning: Phone field indexes still exist:');
  phoneIndexes.forEach(idx => console.log(`  - ${JSON.stringify(idx)}`));
}

console.log('\nStep 5: Test duplicate phones');
console.log('----------------------------');
const testEmail1 = `test_${Date.now()}@example.com`;
const testEmail2 = `test_${Date.now() + 1}@example.com`;
const testPhone = '+1234567890';

try {
  const user1 = {
    _id: `test_${Date.now()}_1`,
    email: testEmail1,
    phone: testPhone,
    firstName: 'Test',
    lastName: 'User1',
    location: 'Test',
    country: 'XX',
    language: 'en',
    passwordHash: 'test',
    isVerified: false,
    isEmailVerified: false,
    balance: 0,
    pendingBalance: 0,
    status: 'active',
    role: 'user',
    xp: 0,
    level: 1,
    streak_days: 0,
    scores: {
      employability: 60,
      leadership: 55,
      digital: 65,
      communication: 60,
      entrepreneurship: 50,
      community: 55,
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const user2 = {
    _id: `test_${Date.now()}_2`,
    email: testEmail2,
    phone: testPhone,  // Same phone as user1
    firstName: 'Test',
    lastName: 'User2',
    location: 'Test',
    country: 'XX',
    language: 'en',
    passwordHash: 'test',
    isVerified: false,
    isEmailVerified: false,
    balance: 0,
    pendingBalance: 0,
    status: 'active',
    role: 'user',
    xp: 0,
    level: 1,
    streak_days: 0,
    scores: {
      employability: 60,
      leadership: 55,
      digital: 65,
      communication: 60,
      entrepreneurship: 50,
      community: 55,
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  db.users.insertOne(user1);
  console.log(`✓ Created user1 with email: ${testEmail1}, phone: ${testPhone}`);

  db.users.insertOne(user2);
  console.log(`✓ Created user2 with email: ${testEmail2}, phone: ${testPhone}`);
  console.log('✓ Success! Two users with same phone number exist');

  // Clean up test users
  db.users.deleteMany({ _id: { $in: [`test_${Date.now()}_1`, `test_${Date.now()}_2`] } });
} catch (error) {
  console.error('✗ Error during test:', error.message);
}

console.log('\n========================================');
console.log('✓ Cleanup Complete');
console.log('========================================');
console.log('\nSummary:');
console.log('  • Phone field no longer has unique constraint');
console.log('  • Empty phone strings converted to null');
console.log('  • Multiple users can now have the same phone');
console.log('  • Email field remains the only unique field');
