/**
 * Script de suppression d'un Super Admin A
 * Usage : npm run delete-super-admin -- --email=admin@asuka.com --confirm=true
 */
import 'dotenv/config';
import { connectDB, getCollections } from '../src/db';

async function main() {
  const args = Object.fromEntries(
    process.argv.slice(2)
      .filter(a => a.startsWith('--'))
      .map(a => a.replace('--', '').split('=') as [string, string])
  );

  const { email, confirm } = args;

  if (!email) {
    console.error('❌ Argument --email manquant.');
    console.error('   Usage: npm run delete-super-admin -- --email=admin@asuka.com --confirm=true');
    process.exit(1);
  }

  if (confirm !== 'true') {
    console.error('❌ Confirmation requise. Ajoutez --confirm=true pour supprimer.');
    console.error(`   npm run delete-super-admin -- --email=${email} --confirm=true`);
    process.exit(1);
  }

  await connectDB();
  const collections = await getCollections();

  const user = await collections.users.findOne({ email: email.toLowerCase() }) as any;
  if (!user) {
    console.error(`❌ Aucun utilisateur trouvé avec l'email "${email}"`);
    process.exit(1);
  }

  if (user.role !== 'admin_super') {
    console.error(`❌ L'utilisateur "${email}" n'est pas un Super Admin (role: ${user.role})`);
    console.error('   Ce script ne supprime que les comptes admin_super.');
    process.exit(1);
  }

  const userId = String(user._id);
  const adminProfileId = user.adminProfile ? String(user.adminProfile) : null;

  // Supprimer le profil admin
  if (adminProfileId) {
    const deleted = await (collections.adminProfiles as any).deleteOne({ _id: adminProfileId });
    console.log(`   AdminProfile supprimé : ${deleted.deletedCount > 0 ? '✓' : '(introuvable)'}`);
  }

  // Supprimer le user
  await collections.users.deleteOne({ _id: userId });

  console.log('✅ Super Admin supprimé avec succès');
  console.log(`   Email   : ${email}`);
  console.log(`   UserId  : ${userId}`);
  if (adminProfileId) console.log(`   AdminId : ${adminProfileId}`);
  process.exit(0);
}

main().catch(e => {
  console.error('❌ Erreur inattendue:', e instanceof Error ? e.message : e);
  process.exit(1);
});
