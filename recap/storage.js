const { BlobServiceClient } = require('@azure/storage-blob');
function createUploader(env, makeClient = value => BlobServiceClient.fromConnectionString(value)) {
  if (!env.AZURE_STORAGE_CONNECTION_STRING) throw new Error('AZURE_STORAGE_CONNECTION_STRING is required');
  if (!env.AZURE_STORAGE_CONTAINER) throw new Error('AZURE_STORAGE_CONTAINER is required');
  if (!/^(?!.*--)[a-z0-9](?:[a-z0-9-]{1,61})[a-z0-9]$/.test(env.AZURE_STORAGE_CONTAINER)) throw new Error('AZURE_STORAGE_CONTAINER is invalid');
  const container = makeClient(env.AZURE_STORAGE_CONNECTION_STRING).getContainerClient(env.AZURE_STORAGE_CONTAINER);
  return (name, stream, type, options = {}) => container.getBlockBlobClient(name).uploadStream(stream, 4 * 1024 * 1024, 2, {blobHTTPHeaders: {blobContentType:type}, onProgress:options.onProgress, abortSignal:options.abortSignal});
}
module.exports = { createUploader };
