import { handleFacebookDataDeletionStatus } from '../lib/facebook-data-deletion.js';

// Endpoint serverless (Vercel) consultado pela página exclusao-dados.html para checar o status da solicitação
export default function facebookDataDeletionStatus(req, res) {
  return handleFacebookDataDeletionStatus(req, res);
}
