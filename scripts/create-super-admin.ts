/**
 * Script de création du Super Admin (niveau le plus haut)
 * Usage : npm run create-super-admin -- --email=elvis.adj01@gmail.com --password=superadmin1234
 *
 * Le compte est créé sans nom (firstName/lastName vides) et sans vérification
 * d'email initiale. Un lien de vérification est envoyé par email. Le super
 * admin complète son profil à la première connexion.
 */
import 'dotenv/config';
import { connectDB, getCollections } from '../src/db';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { sendValidationEmail } from '../src/services/email';
import env from '../src/config';

async function main() {
  const args = Object.fromEntries(
    process.argv.slice(2)
      .filter(a => a.startsWith('--'))
      .map(a => {
        const [key, ...rest] = a.replace('--', '').split('=');
        return [key, rest.join('=')] as [string, string];
      })
  );

  const { email, password } = args;

  if (!email || !password) {
    console.error('❌ Arguments manquants.');
    console.error('   Usage: npm run create-super-admin -- --email=admin@asuka.com --password=Temp1234!');
    process.exit(1);
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('❌ Adresse email invalide.');
    process.exit(1);
  }

  if (password.length < 12) {
    console.error('❌ Le mot de passe doit faire au moins 12 caractères.');
    process.exit(1);
  }

  await connectDB();
  const collections = await getCollections();

  const existing = await collections.users.findOne({ email: email.toLowerCase() });
  if (existing) {
    console.error(`❌ Un utilisateur avec l'email "${email}" existe déjà (role: ${(existing as any).role})`);
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const userId = randomUUID();
  const adminProfileId = randomUUID();
  const verificationToken = randomUUID();
  const verificationTokenExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 jours

  // Insertion directe pour contourner les validateurs Mongoose sur firstName/lastName
  // (champs volontairement vides — complétés à la première connexion)
  await (collections.users as any).collection.insertOne({
    _id: userId,
    email: email.toLowerCase(),
    passwordHash,
    role: 'admin_super',
    adminProfile: adminProfileId,

    firstName: '',
    lastName: '',
    full_name: '',
    location: '',
    country: '',
    language: 'fr',

    isVerified: false,
    isEmailVerified: false,
    onboarded: false,

    mustChangePassword: true,
    mustCompleteProfile: true,
    hasUserProfile: false,

    verificationToken,
    verificationTokenExpiry,

    xp: 0,
    level: 1,
    streak_days: 0,
    balance: 0,
    pendingBalance: 0,
    status: 'active',

    createdAt: new Date(),
    updatedAt: new Date(),
  });

  await (collections.adminProfiles as any).collection.insertOne({
    _id: adminProfileId,
    userId,
    email: email.toLowerCase(),
    firstName: '',
    lastName: '',
    role: 'super_admin',
    status: 'pending',
    parentAdminId: null,
    createdBy: null,
    permissions: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const verificationUrl = `${env.FRONTEND_URL || 'http://localhost:5173'}/auth/validate-email?token=${verificationToken}&role=admin`;

  const emailResult = await sendValidationEmail({
    email: email.toLowerCase(),
    validationLink: verificationUrl,
    firstName: 'Admin',
    language: 'fr',
  });

  if (!emailResult.success) {
    console.warn(`⚠️  Compte créé mais l'email de vérification n'a pas pu être envoyé : ${emailResult.error}`);
    console.warn(`   Lien de vérification : ${verificationUrl}`);
  }

  console.log('');
  console.log('✅ Super Admin créé');
  console.log(`   Email       : ${email}`);
  console.log(`   Statut      : En attente de vérification email`);
  console.log(`   Mail envoyé : ${emailResult.success ? email : 'ECHEC — voir avertissement ci-dessus'}`);
  console.log('');
  console.log('⚠️  Transmets le mot de passe temporaire à la personne par canal sécurisé.');
  console.log('');

  process.exit(0);
}

main().catch(e => {
  console.error('❌ Erreur inattendue:', e instanceof Error ? e.message : e);
  process.exit(1);
});
