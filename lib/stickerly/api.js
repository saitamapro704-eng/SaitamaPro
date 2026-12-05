import axios from 'axios';

export const STICKERLY_API_KEY = 'sylph-d7ed7664';
export const STICKERLY_API_BASE = 'https://www.sylphyy.xyz';

const api = axios.create({
  baseURL: STICKERLY_API_BASE,
  timeout: 60000,
  headers: {
    'X-API-Key': STICKERLY_API_KEY,
    Accept: 'application/json'
  }
});

export async function searchStickerly(query) {
  const { data } = await api.get('/search/stickerly', {
    params: { q: query }
  });

  if (!data?.status || !Array.isArray(data.result)) {
    throw new Error(data?.message || 'La API no devolvió resultados válidos.');
  }

  return data.result;
}

export async function downloadStickerly(url) {
  const { data } = await api.get('/download/stickerly', {
    params: { url }
  });

  if (!data?.status || !data?.result) {
    throw new Error(data?.message || 'No se pudo obtener el paquete.');
  }

  return data.result;
}

export async function downloadStickerFile(url) {
  const response = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 60000,
    maxContentLength: 15 * 1024 * 1024
  });

  return new Uint8Array(response.data);
}
