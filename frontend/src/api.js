export async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const url = new URL(`/api${path}`, window.location.origin);
  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });
  if (response.status === 204) return null;
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
  return result;
}

export const money = (value) => `Rs. ${Number(value || 0).toLocaleString('en-PK', {
  maximumFractionDigits: 0,
})}`;

export const imageUrl = (image) => {
  if (!image) return '';
  return typeof image === 'string' ? image : image.url || '';
};

export async function getAllPublicProducts() {
  const all = [];
  let page = 1;
  let pages = 1;
  while (page <= pages) {
    const result = await api(`/products?page=${page}&limit=48`);
    all.push(...result.products);
    pages = result.pages;
    page += 1;
  }
  return all;
}
