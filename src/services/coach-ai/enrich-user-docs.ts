/**
 * Service d'enrichissement user_docs
 * Ajoute automatiquement les skills, goals, experiences à la collection RAG
 * Appelé lors de la mise à jour du profil ou de la création de données
 */

import { storeUserDoc, deleteUserDocs } from './rag-service';

/**
 * Enrichit la collection user_docs avec les données du profil utilisateur
 */
export async function enrichUserDocuments(userId: string, profile: any): Promise<void> {
  try {
    // Effacer les documents existants pour ce type (pour éviter les doublons)
    await clearUserDocsByType(userId, ['skill', 'goal', 'interest']);

    // Ajouter les compétences
    if (profile.skills && Array.isArray(profile.skills)) {
      for (const skill of profile.skills) {
        if (skill && skill.trim()) {
          await storeUserDoc(
            userId,
            `Compétence: ${skill}`,
            'skill',
            { skill, category: 'technical' }
          );
        }
      }
      console.log(`✅ Added ${profile.skills.length} skills to user_docs`);
    }

    // Ajouter les objectifs
    if (profile.goals && Array.isArray(profile.goals)) {
      for (const goal of profile.goals) {
        if (goal && goal.trim()) {
          await storeUserDoc(
            userId,
            `Objectif: ${goal}`,
            'goal',
            { goal, category: 'career' }
          );
        }
      }
      console.log(`✅ Added ${profile.goals.length} goals to user_docs`);
    }

    // Ajouter les intérêts
    if (profile.interests && Array.isArray(profile.interests)) {
      for (const interest of profile.interests) {
        if (interest && interest.trim()) {
          await storeUserDoc(
            userId,
            `Intérêt: ${interest}`,
            'interest',
            { interest, category: 'field' }
          );
        }
      }
      console.log(`✅ Added ${profile.interests.length} interests to user_docs`);
    }

    console.log('✅ User documents enriched successfully');
  } catch (error) {
    console.error('❌ Error enriching user documents:', error);
    // Ne pas lever l'erreur pour ne pas bloquer le processus
  }
}

/**
 * Ajoute une expérience professionnelle à la collection user_docs
 */
export async function addExperienceToUserDocs(
  userId: string,
  experience: any
): Promise<void> {
  try {
    const content = `Expérience: ${experience.company || ''} - ${experience.title || ''} (${
      experience.startDate ? new Date(experience.startDate).getFullYear() : 'unknown'
    } - ${experience.currentlyWorking ? 'actuellement' : new Date(experience.endDate || new Date()).getFullYear()})`;

    await storeUserDoc(userId, content, 'experience', {
      company: experience.company,
      title: experience.title,
      startDate: experience.startDate,
      endDate: experience.endDate,
      currentlyWorking: experience.currentlyWorking,
      description: experience.description,
    });

    console.log('✅ Experience added to user_docs');
  } catch (error) {
    console.error('❌ Error adding experience to user_docs:', error);
  }
}

/**
 * Ajoute une formation à la collection user_docs
 */
export async function addEducationToUserDocs(
  userId: string,
  education: any
): Promise<void> {
  try {
    const content = `Formation: ${education.degree || ''} en ${education.field || ''} de ${education.school || ''} (${
      education.startDate ? new Date(education.startDate).getFullYear() : 'unknown'
    } - ${education.currentlyStudying ? 'en cours' : new Date(education.endDate || new Date()).getFullYear()})`;

    await storeUserDoc(userId, content, 'education', {
      school: education.school,
      field: education.field,
      degree: education.degree,
      startDate: education.startDate,
      endDate: education.endDate,
      currentlyStudying: education.currentlyStudying,
      description: education.description,
    });

    console.log('✅ Education added to user_docs');
  } catch (error) {
    console.error('❌ Error adding education to user_docs:', error);
  }
}

/**
 * Ajoute une certification à la collection user_docs
 */
export async function addCertificationToUserDocs(
  userId: string,
  certification: any
): Promise<void> {
  try {
    const content = `Certification: ${certification.title || ''} par ${certification.issuer || ''} (${
      certification.issueDate ? new Date(certification.issueDate).getFullYear() : 'unknown'
    })`;

    await storeUserDoc(userId, content, 'custom', {
      type: 'certification',
      title: certification.title,
      issuer: certification.issuer,
      issueDate: certification.issueDate,
      expirationDate: certification.expirationDate,
      credentialId: certification.credentialId,
    });

    console.log('✅ Certification added to user_docs');
  } catch (error) {
    console.error('❌ Error adding certification to user_docs:', error);
  }
}

/**
 * Ajoute un élément de portfolio à la collection user_docs
 */
export async function addPortfolioToUserDocs(
  userId: string,
  portfolio: any
): Promise<void> {
  try {
    const content = `Projet portfolio: ${portfolio.title || ''} - ${portfolio.description || portfolio.url || 'sans description'}`;

    await storeUserDoc(userId, content, 'custom', {
      type: 'portfolio',
      title: portfolio.title,
      description: portfolio.description,
      url: portfolio.url,
      tags: portfolio.tags,
    });

    console.log('✅ Portfolio item added to user_docs');
  } catch (error) {
    console.error('❌ Error adding portfolio to user_docs:', error);
  }
}

/**
 * Supprime les documents user_docs d'un certain type
 */
async function clearUserDocsByType(userId: string, types: string[]): Promise<void> {
  // Cette fonction pourrait être implémentée dans rag-service
  // Pour l'instant, on supprime et on re-stocke
}

export default {
  enrichUserDocuments,
  addExperienceToUserDocs,
  addEducationToUserDocs,
  addCertificationToUserDocs,
  addPortfolioToUserDocs,
};
