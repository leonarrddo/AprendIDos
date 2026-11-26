import { handleFacebookDataDeletion } from '../lib/facebook-data-deletion.js';

// Endpoint serverless (Vercel) que recebe o callback POST de exclusão de dados enviado pela Meta
export default function facebookDataDeletion(req, res) {
  return handleFacebookDataDeletion(req, res);
}
