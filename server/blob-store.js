import fs from 'node:fs/promises';
import path from 'node:path';
import { getStore as getNetlifyStore } from '@netlify/blobs';
import { rootDir } from './config.js';

const LOCAL_BLOB_DIR = path.join(rootDir, '.local-data', 'blobs');

function isNetlifyRuntime() {
  return Boolean(process.env.NETLIFY || process.env.NETLIFY_BLOBS_CONTEXT);
}

export function createLocalStore(name, root = LOCAL_BLOB_DIR) {
  const storeDir = path.join(root, name);

  function filePath(key) {
    if (typeof key !== 'string' || !/^[a-zA-Z0-9._-]+$/.test(key) || key === '.' || key === '..') {
      throw new TypeError('Nieprawidłowy klucz lokalnego pliku Blobs.');
    }
    return path.join(storeDir, key);
  }

  return {
    async get(key, options = {}) {
      try {
        const data = await fs.readFile(filePath(key));
        if (options.type === 'arrayBuffer') {
          return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
        }
        return data.toString('utf8');
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },
    async set(key, value) {
      const target = filePath(key);
      await fs.mkdir(storeDir, { recursive: true });
      await fs.writeFile(target, value);
    },
    async delete(key) {
      try {
        await fs.unlink(filePath(key));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    },
  };
}

export function getBlobStore(name, options) {
  return isNetlifyRuntime() ? getNetlifyStore({ name, ...options }) : createLocalStore(name);
}
