export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function escapeXml(value) {
  return escapeHtml(value);
}

function replaceMeta(html, attribute, key, content) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const expression = new RegExp(`<meta\\s+[^>]*\\b${attribute}\\s*=\\s*(["'])${escapedKey}\\1[^>]*>`, 'i');
  const tag = `<meta ${attribute}="${escapeHtml(key)}" content="${escapeHtml(content)}" />`;
  return expression.test(html) ? html.replace(expression, tag) : html.replace(/<\/head>/i, `${tag}\n</head>`);
}

function replaceCanonical(html, canonical) {
  const expression = /<link\s+[^>]*\brel\s*=\s*(["'])canonical\1[^>]*>/i;
  const tag = `<link rel="canonical" href="${escapeHtml(canonical)}" />`;
  return expression.test(html) ? html.replace(expression, tag) : html.replace(/<\/head>/i, `${tag}\n</head>`);
}

export function renderSeoDocument(indexHtml, metadata) {
  let html = indexHtml.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(metadata.title)}</title>`);
  html = replaceMeta(html, 'name', 'description', metadata.description);
  html = replaceMeta(html, 'name', 'robots', metadata.robots);
  html = replaceMeta(html, 'property', 'og:type', metadata.type || 'website');
  html = replaceMeta(html, 'property', 'og:title', metadata.title);
  html = replaceMeta(html, 'property', 'og:description', metadata.description);
  html = replaceMeta(html, 'property', 'og:url', metadata.publicUrl || metadata.canonical || '');
  html = replaceMeta(html, 'property', 'og:image', metadata.image);
  html = replaceMeta(html, 'name', 'twitter:card', 'summary_large_image');
  html = replaceMeta(html, 'name', 'twitter:title', metadata.title);
  html = replaceMeta(html, 'name', 'twitter:description', metadata.description);
  html = replaceMeta(html, 'name', 'twitter:image', metadata.image);
  if (metadata.canonical) html = replaceCanonical(html, metadata.canonical);
  else html = html.replace(/<link\s+[^>]*\brel\s*=\s*(["'])canonical\1[^>]*>/i, '');

  html = html.replace(/<script[^>]*id=["']seo-structured-data["'][\s\S]*?<\/script>/gi, '');
  if (metadata.structuredData) {
    const json = JSON.stringify(metadata.structuredData).replace(/</g, '\\u003c');
    html = html.replace(/<\/head>/i, `<script id="seo-structured-data" type="application/ld+json">${json}</script>\n</head>`);
  }

  if (metadata.fallbackHtml) {
    html = html.replace(/<div id="root">\s*<\/div>/i, `<div id="root">${metadata.fallbackHtml}</div>`);
  }
  if (metadata.bootstrapData) {
    const json = JSON.stringify(metadata.bootstrapData).replace(/</g, '\\u003c');
    html = html.replace(/<\/body>/i, `<script id="nfc-bootstrap-data" type="application/json">${json}</script>\n</body>`);
  }
  return html;
}

export function buildRobotsTxt({ siteOrigin, indexingEnabled }) {
  const rules = indexingEnabled
    ? 'User-agent: *\nAllow: /\nDisallow: /api/\n'
    : 'User-agent: *\nDisallow: /\n';
  return `${rules}${indexingEnabled ? `Sitemap: ${siteOrigin}/sitemap.xml\n` : ''}`;
}

export function buildSitemapXml({ siteOrigin, categories, products, indexingEnabled = true }) {
  const routes = indexingEnabled ? [
    { path: '/', lastmod: null },
    { path: '/shop', lastmod: null },
    { path: '/frames', lastmod: null },
    { path: '/mirrors', lastmod: null },
    { path: '/clocks', lastmod: null },
    { path: '/contact', lastmod: null },
    ...categories.map((category) => ({
      path: `/category/${encodeURIComponent(category.slug)}`,
      lastmod: category.updatedAt,
    })),
    ...products.map((product) => ({
      path: `/product/${encodeURIComponent(product.slug)}`,
      lastmod: product.updatedAt,
    })),
  ] : [];
  const urls = routes.map(({ path, lastmod }) => {
    const date = lastmod ? new Date(lastmod) : null;
    const lastmodTag = date && Number.isFinite(date.getTime())
      ? `<lastmod>${date.toISOString()}</lastmod>`
      : '';
    return `<url><loc>${escapeXml(new URL(path, siteOrigin).href)}</loc>${lastmodTag}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`;
}
