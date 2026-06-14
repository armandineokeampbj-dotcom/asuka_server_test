/**
 * Service RAG pour Coach IA avec MongoDB Vector Search
 * Utilise Gemini text-embedding-004 pour générer les embeddings
 * Stocke dans collection user_docs avec index vectoriel MongoDB 7+
 */

import { GoogleGenerativeAI } from '@google/generative-ai';
import mongoose from 'mongoose';
import env from '../../config';

const geminiClient = new GoogleGenerativeAI(env.GOOGLE_GENAI_API_KEY);

/**
 * Schéma MongoDB pour les documents utilisateur avec embeddings
 */
const userDocsSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      index: true,
    },
    content: {
      type: String,
      required: true,
    },
    type: {
      type: String,
      enum: ['goal', 'skill', 'experience', 'education', 'interest', 'custom'],
      default: 'custom',
    },
    embedding: {
      type: [Number],
      required: true,
      // Index vectoriel MongoDB: 768 dimensions, cosine similarity
      // L'index doit être créé manuellement via MongoDB Atlas ou CLI
    },
    createdAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    metadata: mongoose.Schema.Types.Mixed,
  },
  { collection: 'user_docs' }
);

let UserDoc: any = null;

/**
 * Initialise le modèle UserDoc et crée les index si nécessaire
 */
export async function initializeRAG() {
  try {
    if (!UserDoc) {
      UserDoc = mongoose.model('UserDoc', userDocsSchema);
    }

    console.log('✅ RAG service initialized');
  } catch (error) {
    console.error('❌ Error initializing RAG service:', error);
  }
}

/**
 * Génère un embedding pour un texte
 * Utilise Gemini text-embedding-004
 */
export async function generateEmbedding(text: string): Promise<number[]> {
  try {
    const model = geminiClient.getGenerativeModel({
      model: 'text-embedding-004',
    });

    const result = await model.embedContent(text);

    const embedding = result.embedding?.values || [];
    return embedding as number[];
  } catch (error) {
    console.error('❌ Error generating embedding:', error);
    throw error;
  }
}

/**
 * Stocke ou met à jour un document utilisateur avec embedding
 */
export async function storeUserDoc(
  userId: string,
  content: string,
  type: string = 'custom',
  metadata: any = {}
): Promise<void> {
  try {
    if (!UserDoc) {
      await initializeRAG();
    }

    // Générer l'embedding
    const embedding = await generateEmbedding(content);

    // Vérifier si un document similaire existe déjà
    const existingDoc = await UserDoc.findOne({
      userId,
      type,
      content: content.substring(0, 100), // Match sur le début du contenu
    });

    if (existingDoc) {
      // Mettre à jour le document existant
      await UserDoc.updateOne(
        { _id: existingDoc._id },
        {
          embedding,
          metadata,
          createdAt: new Date(),
        }
      );

      console.log('✅ Updated user doc:', { userId, type });
    } else {
      // Créer un nouveau document
      const doc = new UserDoc({
        userId,
        content,
        type,
        embedding,
        metadata,
      });

      await doc.save();
      console.log('✅ Stored user doc:', { userId, type });
    }
  } catch (error) {
    console.error('❌ Error storing user doc:', { userId, type, error });
    // Ne pas lever l'erreur pour ne pas bloquer le coach
  }
}

/**
 * Cherche les documents les plus pertinents pour une requête utilisateur
 * Utilise MongoDB Vector Search
 */
export async function searchUserDocs(
  userId: string,
  query: string,
  limit: number = 3
): Promise<Array<{ content: string; type: string; score?: number }>> {
  try {
    if (!UserDoc) {
      await initializeRAG();
    }

    // Générer l'embedding de la requête
    const queryEmbedding = await generateEmbedding(query);

    // Rechercher les documents similaires en utilisant MongoDB Vector Search
    // Note: Nécessite MongoDB 7.0+ avec index vectoriel activé
    const results = await UserDoc.aggregate([
      {
        $search: {
          cosmosSearch: {
            vector: queryEmbedding,
            k: limit,
          },
          returnScore: true,
        },
      },
      {
        $match: {
          userId: userId,
        },
      },
      {
        $project: {
          content: 1,
          type: 1,
          score: { $meta: 'searchScore' },
        },
      },
      {
        $limit: limit,
      },
    ]);

    console.log('✅ Found relevant user docs:', { userId, count: results.length });

    return results;
  } catch (error) {
    // Fallback: Si Vector Search n'est pas configuré, retourner une recherche textuelle simple
    console.warn('⚠️  Vector search failed, using keyword search:', error);

    try {
      const keywordResults = await UserDoc.find(
        {
          userId,
          $text: { $search: query },
        },
        { score: { $meta: 'textScore' } }
      )
        .sort({ score: { $meta: 'textScore' } })
        .limit(limit)
        .lean();

      return keywordResults.map((doc: any) => ({
        content: doc.content,
        type: doc.type,
      }));
    } catch {
      // Si même la recherche textuelle échoue, retourner vide
      return [];
    }
  }
}

/**
 * Récupère les documents récents d'un utilisateur
 */
export async function getUserDocsRecent(
  userId: string,
  limit: number = 5
): Promise<Array<{ content: string; type: string }>> {
  try {
    if (!UserDoc) {
      await initializeRAG();
    }

    const results = await UserDoc.find({ userId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('content type')
      .lean();

    return results;
  } catch (error) {
    console.error('❌ Error fetching recent user docs:', error);
    return [];
  }
}

/**
 * Supprime tous les documents d'un utilisateur (e.g., lors de suppression de compte)
 */
export async function deleteUserDocs(userId: string): Promise<void> {
  try {
    if (!UserDoc) {
      await initializeRAG();
    }

    const result = await UserDoc.deleteMany({ userId });

    console.log('✅ Deleted user docs:', { userId, count: result.deletedCount });
  } catch (error) {
    console.error('❌ Error deleting user docs:', { userId, error });
  }
}

export default {
  initializeRAG,
  generateEmbedding,
  storeUserDoc,
  searchUserDocs,
  getUserDocsRecent,
  deleteUserDocs,
};
