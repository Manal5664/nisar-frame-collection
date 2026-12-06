import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, getAllPublicProducts, imageUrl, money } from './api.js';
import { Notice, PageTitle, ProductCard, ProductGrid } from './components.jsx';
import {
  clearShopFilterParams,
  normalizeCategoryFilterParams,
  updateShopFilterParams,
} from './shop-filter-params.js';
import { useAuth, useCart } from './contexts.jsx';
import {
  CATEGORY_SEO,
  CONTACT_SEO,
  HOMEPAGE_SEO,
  LANDING_PAGE_SEO,
  PRODUCT_SEO,
} from './seo-content.js';

function Loading({ label = 'Loading the collection…' }) {
  return <div className="loading-state" role="status">{label}</div>;
}

function ErrorState({ error, retry }) {
  return <div className="empty-state"><h2>We couldn’t load this page</h2><p>{error}</p>{retry && <button className="button button-dark" onClick={retry}>Try again</button>}</div>;
}

function updateMeta(attribute, key, content) {
  let element = [...document.querySelectorAll('meta')].find((item) => item.getAttribute(attribute) === key);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.content = content;
}

function usePageMetadata(title, description, {
  indexingEnabled,
  indexable = true,
  image = '/legacy-static/images/gallery-wall-hero.webp',
  type = 'website',
  structuredData,
} = {}) {
  const { pathname } = useLocation();
  const structuredDataJson = structuredData ? JSON.stringify(structuredData).replace(/</g, '\\u003c') : '';
  useEffect(() => {
    document.title = title || "Nisar's Frame Collection";
    const pageDescription = (description || "Explore Nisar's Frame Collection.").slice(0, 320);
    const pageUrl = new URL(pathname, window.location.origin).href;
    updateMeta('name', 'description', pageDescription);
    updateMeta('property', 'og:title', title || "Nisar's Frame Collection");
    updateMeta('property', 'og:description', pageDescription);
    updateMeta('property', 'og:type', type);
    updateMeta('property', 'og:url', pageUrl);
    updateMeta('name', 'twitter:title', title || "Nisar's Frame Collection");
    updateMeta('name', 'twitter:description', pageDescription);
    updateMeta('name', 'twitter:card', 'summary_large_image');
    if (image) {
      const absoluteImage = new URL(image, window.location.origin).href;
      updateMeta('property', 'og:image', absoluteImage);
      updateMeta('name', 'twitter:image', absoluteImage);
    }

    const canonical = document.querySelector('link[rel="canonical"]');
    if (indexingEnabled && indexable) {
      const canonicalLink = canonical || document.createElement('link');
      canonicalLink.rel = 'canonical';
      canonicalLink.href = pageUrl;
      if (!canonical) document.head.appendChild(canonicalLink);
    } else {
      canonical?.remove();
    }
    if (typeof indexingEnabled === 'boolean') {
      updateMeta('name', 'robots', indexingEnabled && indexable ? 'index, follow' : 'noindex, nofollow');
    }
    const currentStructuredData = document.getElementById('seo-structured-data');
    if (currentStructuredData) currentStructuredData.remove();
    if (structuredDataJson) {
      const script = document.createElement('script');
      script.id = 'seo-structured-data';
      script.type = 'application/ld+json';
      script.textContent = structuredDataJson;
      document.head.appendChild(script);
    }
  }, [title, description, pathname, indexingEnabled, indexable, image, type, structuredDataJson]);
}

export function HomePage({ settings: sharedSettings, categories: sharedCategories, initialData = null }) {
  const [data, setData] = useState(initialData);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!initialData);
  const { addToCart } = useCart();
  const load = () => {
    if (!data) setLoading(true);
    api('/storefront/home').then(setData).catch((reason) => {
      if (!data) setError(reason.message);
    }).finally(() => setLoading(false));
  };
  useEffect(load, []);
  const settings = data?.settings || sharedSettings || {};
  const categories = data?.categories?.length ? data.categories : sharedCategories || [];
  const featured = data ? (data.bestSellers.length ? data.bestSellers : data.featured) : [];
  const seoProducts = data?.seoProducts || [];
  usePageMetadata(
    HOMEPAGE_SEO.title,
    HOMEPAGE_SEO.description,
    {
      indexingEnabled: sharedSettings?.searchIndexingEnabled,
      image: settings.heroImage || '/legacy-static/images/gallery-wall-hero.webp',
      structuredData: [
        {
          '@context': 'https://schema.org',
          '@type': 'Organization',
          name: settings.storeName || "Nisar's Frame Collection",
          url: window.location.origin,
          logo: settings.logo ? new URL(settings.logo, window.location.origin).href : new URL('/legacy-static/images/gallery-wall-hero.webp', window.location.origin).href,
        },
        {
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: settings.storeName || "Nisar's Frame Collection",
          url: window.location.origin,
          potentialAction: {
            '@type': 'SearchAction',
            target: `${window.location.origin}/shop?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        },
      ],
    },
  );

  return <>
    <section className="editorial-hero">
      <div className="hero-copy">
        <p className="eyebrow">{settings.storeName || "Nisar's Frame Collection"}</p>
        <h1>{settings.heroHeading || 'Timeless Frames.'}<em>{settings.heroHeading?.includes('.') ? '' : ' Beautiful Spaces.'}</em></h1>
        <p>{settings.heroSubheading || 'Discover handcrafted frames and elegant mirrors designed to bring character, warmth and sophistication to your home.'}</p>
        <div className="hero-actions">
          <Link className="button button-dark" to={settings.heroButtonLink1 || '/frames'}>{settings.heroButtonText1 || 'Explore collection'} <span>↗</span></Link>
          <Link className="button button-outline" to={settings.heroButtonLink2 || '/mirrors'}>{settings.heroButtonText2 || 'Shop mirrors'} <span>↗</span></Link>
        </div>
        <p className="hero-note">Picture frames · Islamic calligraphy frames · Decorative mirrors · Fancy wall clocks · Karachi, Pakistan</p>
      </div>
      <div className="hero-visual">
        <img src={settings.heroImage || '/legacy-static/images/gallery-wall-hero.webp'} alt="A warm living room with a gallery wall of picture frames" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
        <span>A room shaped by the details</span>
      </div>
    </section>
    <section className="section-wrap">
      <div className="section-head"><div><p className="eyebrow">A thoughtful place to begin</p><h2>Find your perfect style</h2></div><Link className="text-link" to="/shop">View all products ↗</Link></div>
      {error ? <ErrorState error={error} retry={load} /> : loading && !categories.length ? <Loading /> : <nav className="category-grid" aria-label="Shop categories">
        {categories.map((category, index) => {
          const sample = featured.find((item) => String(item.category?.id || item.category?._id) === String(category._id));
          return <Link className="category-card" to={`/category/${category.slug}`} key={category._id || category.id}>
            <div className={`category-image category-image-${index % 3}`}>
              {(category.image || sample?.primaryImage?.url) && <img src={category.image || sample.primaryImage.url} alt={category.name} loading="lazy" />}
              {!category.image && !sample?.primaryImage?.url && <span>{category.name}</span>}
            </div><span className="category-title">{category.name}<b>↗</b></span>
          </Link>;
        })}
      </nav>}
    </section>
    <section className="section-wrap featured-wrap">
      <div className="section-head"><div><p className="eyebrow">Selected from the collection</p><h2>Featured collection</h2></div><Link className="text-link" to="/shop">Discover everything ↗</Link></div>
      {loading && !data ? <Loading /> : error ? <ErrorState error={error} retry={load} /> : <ProductGrid products={featured} addToCart={addToCart} empty="Products will appear here after the catalogue is migrated or added by an administrator." />}
    </section>
    <section className="editorial-split">
      <div className="split-image">{featured[0]?.primaryImage?.url && <img src={featured[0].primaryImage.url} alt={featured[0].name} loading="lazy" />}</div>
      <div className="split-copy"><p className="eyebrow">A brighter perspective</p><h2>Reflect your individual style</h2><p>Discover mirror shapes, finishes and sizes in the collection, and find a piece that feels right for your space.</p><Link className="button button-dark" to="/mirrors">Shop mirrors ↗</Link></div>
    </section>
    <section className="service-strip"><div><strong>Made for your home</strong><span>Picture and decorative frames, Islamic calligraphy frames, mirrors and wall clocks</span></div><div><strong>Cash on Delivery</strong><span>Pay in Pakistani Rupees when it arrives</span></div><div><strong>Custom framing enquiries</strong><span>Ask about picture-frame sizes or mirror dimensions</span><Link to="/contact">Contact the workshop in Karachi ↗</Link></div></section>
    <nav className="homepage-product-links" aria-label="Explore products"><h2>Explore the collection</h2><ul>{seoProducts.map((product) => <li key={product.id || product._id}><Link to={`/product/${product.slug}`}>{product.name}</Link></li>)}</ul></nav>
  </>;
}

export function ShopPage({ type, title, indexingEnabled }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { pathname } = useLocation();
  const { slug } = useParams();
  const { addToCart } = useCart();
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [categoriesLoaded, setCategoriesLoaded] = useState(false);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const rawParamsKey = searchParams.toString();
  const categorySelected = Boolean(slug || searchParams.get('category'));
  const normalizedSearchParams = useMemo(
    () => normalizeCategoryFilterParams(searchParams, categorySelected, type),
    [searchParams, rawParamsKey, categorySelected, type],
  );
  const paramsKey = normalizedSearchParams.toString();
  const search = normalizedSearchParams.get('q') || '';
  const queryCategory = slug || normalizedSearchParams.get('category') || '';
  const page = Number(normalizedSearchParams.get('page') || 1);
  useEffect(() => {
    if (paramsKey !== rawParamsKey) {
      setSearchParams(normalizedSearchParams, { replace: true });
    }
  }, [normalizedSearchParams, paramsKey, rawParamsKey, setSearchParams]);
  useEffect(() => {
    api('/categories')
      .then(({ categories: rows }) => setCategories(rows))
      .catch((reason) => setError(reason.message))
      .finally(() => setCategoriesLoaded(true));
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams(normalizedSearchParams);
    params.set('page', String(page));
    params.set('limit', '12');
    if (type) params.set('type', type);
    if (slug) params.set('category', slug);
    api(`/products?${params.toString()}`, { signal: controller.signal })
      .then((result) => { setProducts(Array.isArray(result.products) ? result.products : []); setTotal(Number(result.total) || 0); setError(''); })
      .catch((reason) => { if (reason.name !== 'AbortError') setError(reason.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [paramsKey, type, slug]);

  const changeFilter = (key, value) => {
    const next = updateShopFilterParams(normalizedSearchParams, key, value, type);
    setSearchParams(next);
  };
  const heading = title || (slug ? categories.find((category) => category.slug === slug)?.name || 'Category not available' : search ? `Search: ${search}` : 'Shop the collection');
  const categoryMetadata = categories.find((category) => category.slug === slug);
  const seo = slug ? (categoryMetadata ? CATEGORY_SEO[slug] : null)
    : pathname === '/frames' ? LANDING_PAGE_SEO.frames
      : pathname === '/mirrors' ? LANDING_PAGE_SEO.mirrors
        : pathname === '/clocks' ? LANDING_PAGE_SEO.clocks : null;
  usePageMetadata(
    seo?.title || categoryMetadata?.seoTitle || `${heading} — Nisar's Frame Collection`,
    seo?.description || categoryMetadata?.seoDescription || `Browse ${heading.toLowerCase()} from Nisar's Frame Collection.`,
    {
      indexingEnabled,
      indexable: pathname !== '/search' && !search && normalizedSearchParams.size === 0 && (!slug || Boolean(categoryMetadata)),
    },
  );
  const pageCount = Math.max(1, Math.ceil(total / 12));
  const activeFilters = [
    ['q', 'Search'], ['type', 'Type'], ['category', 'Category'], ['shape', 'Shape'],
    ['size', 'Size'], ['minPrice', 'Minimum price'], ['maxPrice', 'Maximum price'],
    ['inStock', 'Availability'], ['sort', 'Sort'],
  ].filter(([key]) => normalizedSearchParams.has(key));

  if (slug && categoriesLoaded && !categoryMetadata) {
    return <div className="page-wrap"><PageTitle kicker="Catalogue" title="Category not available" copy="This category has no active products. Browse the current collection instead." /></div>;
  }

  return <div className="page-wrap">
    {slug && <div className="breadcrumbs"><Link to="/">Home</Link> / {categoryMetadata?.name || heading}</div>}
    <PageTitle kicker="Frames · Mirrors · Clocks · Gallery sets" title={heading} copy={`${total} piece${total === 1 ? '' : 's'} in the collection`} />
    <div className="shop-layout">
      <aside className="filters">
        <div className="filter-heading"><h2>Refine your view</h2><button className="text-button" onClick={() => setSearchParams(clearShopFilterParams(type))}>Clear all</button></div>
        <label>Search<input type="search" value={search} onChange={(event) => changeFilter('q', event.target.value)} placeholder="Name, SKU, material" /></label>
        {!type && <label>Product type<select value={normalizedSearchParams.get('type') || ''} onChange={(event) => changeFilter('type', event.target.value)}><option value="">All pieces</option><option value="FRAME">Frames</option><option value="MIRROR">Mirrors</option><option value="CLOCK">Clocks</option><option value="DECOR">Home decor</option></select></label>}
        <label>Category<select value={queryCategory} onChange={(event) => {
          if (slug) window.location.assign(event.target.value ? `/category/${event.target.value}` : '/shop');
          else changeFilter('category', event.target.value);
        }}><option value="">All categories</option>{categories.map((category) => <option value={category.slug} key={category._id}>{category.name}</option>)}</select></label>
        <label>Shape<select value={normalizedSearchParams.get('shape') || ''} onChange={(event) => changeFilter('shape', event.target.value)}><option value="">Any shape</option>{['rectangle', 'square', 'round', 'arch', 'oval', 'irregular'].map((shape) => <option key={shape} value={shape}>{shape[0].toUpperCase() + shape.slice(1)}</option>)}</select></label>
        <div className="price-filter"><span>Price range (PKR)</span><div><input aria-label="Minimum price" type="number" min="0" placeholder="Min" value={normalizedSearchParams.get('minPrice') || ''} onChange={(event) => changeFilter('minPrice', event.target.value)} /><input aria-label="Maximum price" type="number" min="0" placeholder="Max" value={normalizedSearchParams.get('maxPrice') || ''} onChange={(event) => changeFilter('maxPrice', event.target.value)} /></div></div>
        <label>Size<input type="search" value={normalizedSearchParams.get('size') || ''} onChange={(event) => changeFilter('size', event.target.value)} placeholder="e.g. 16 x 20" /></label>
        <label className="check-label"><input type="checkbox" checked={normalizedSearchParams.get('inStock') === 'true'} onChange={(event) => changeFilter('inStock', event.target.checked ? 'true' : '')} /> In stock only</label>
        {activeFilters.length > 0 && <div className="active-filters" aria-label="Active filters">{activeFilters.map(([key, label]) => <button className="text-button" type="button" key={key} onClick={() => changeFilter(key, '')}>Remove {label}: {key === 'inStock' ? 'in stock' : normalizedSearchParams.get(key)} ×</button>)}</div>}
      </aside>
      <section className="shop-results">
        <div className="results-toolbar"><span>{total} items</span><label>Sort by<select value={normalizedSearchParams.get('sort') || 'featured'} onChange={(event) => changeFilter('sort', event.target.value)}><option value="featured">Featured</option><option value="newest">Newest</option><option value="priceLow">Price: low to high</option><option value="priceHigh">Price: high to low</option><option value="popular">Best sellers</option></select></label></div>
        {error ? <ErrorState error={error} retry={() => setSearchParams(normalizedSearchParams)} /> : loading ? <Loading /> : <ProductGrid products={products} addToCart={addToCart} />}
        {pageCount > 1 && <div className="pagination"><button disabled={page <= 1} onClick={() => changeFilter('page', String(page - 1))}>← Previous</button><span>Page {page} of {pageCount}</span><button disabled={page >= pageCount} onClick={() => changeFilter('page', String(page + 1))}>Next →</button></div>}
      </section>
    </div>
  </div>;
}

export function ProductDetailPage({ settings }) {
  const { slug } = useParams();
  const { addToCart } = useCart();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [active, setActive] = useState(0);
  useEffect(() => {
    setData(null);
    api(`/products/${encodeURIComponent(slug)}`).then(setData).catch((reason) => setError(reason.message));
  }, [slug]);
  const product = data?.product;
  const seo = product && PRODUCT_SEO[product.slug];
  usePageMetadata(
    seo?.title || product?.seoTitle || (product ? `${product.name} — Nisar's Frame Collection` : "Nisar's Frame Collection"),
    seo?.description || product?.seoDescription || product?.shortDescription || '',
    {
      indexingEnabled: settings?.searchIndexingEnabled,
      indexable: Boolean(product),
      image: (product?.images?.find((image) => image.isPrimary) || product?.images?.[0])?.url || '',
      type: 'product',
      structuredData: product ? {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: product.name,
        description: seo?.description || product.seoDescription || product.shortDescription || product.fullDescription || '',
        sku: product.sku,
        category: product.category?.name,
        image: (product.images || []).map((image) => new URL(image.url, window.location.origin).href),
        offers: {
          '@type': 'Offer',
          url: new URL(`/product/${encodeURIComponent(product.slug)}`, window.location.origin).href,
          priceCurrency: 'PKR',
          price: Number(product.price).toFixed(2),
          availability: product.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
          itemCondition: 'https://schema.org/NewCondition',
        },
      } : undefined,
    },
  );
  if (error) return <div className="page-wrap"><ErrorState error={error} /></div>;
  if (!data) return <Loading />;
  const { related } = data;
  const images = product.images || [];
  const activeImage = images[active] || product.primaryImage;
  const whatsapp = `https://wa.me/${String(settings?.whatsapp || '').replace(/\D/g, '')}?text=${encodeURIComponent(`Hello, I'm interested in ${product.name} (${product.sku}).`)}`;
  return <div className="page-wrap">
    <div className="breadcrumbs"><Link to="/">Home</Link> / <Link to={`/category/${product.category?.slug}`}>{product.category?.name}</Link> / {product.name}</div>
    <section className="product-detail">
      <div className="gallery">
        <div className="gallery-main">{imageUrl(activeImage) ? <img src={imageUrl(activeImage)} alt={activeImage?.altText || product.name} /> : <span className="image-fallback">No product image</span>}
          {images.length > 1 && <><button className="gallery-prev" onClick={() => setActive((active + images.length - 1) % images.length)} aria-label="Previous image">‹</button><button className="gallery-next" onClick={() => setActive((active + 1) % images.length)} aria-label="Next image">›</button></>}
        </div>
        {images.length > 1 && <div className="thumbnail-row">{images.map((image, index) => <button className={index === active ? 'thumbnail selected' : 'thumbnail'} key={image._id || index} onClick={() => setActive(index)} aria-label={`View image ${index + 1}`}><img src={image.url} alt={image.altText || `${product.name} view ${index + 1}`} /></button>)}</div>}
      </div>
      <div className="product-description">
        <div className="detail-eyebrow"><span>{product.category?.name}</span><span>SKU: {product.sku}</span></div>
        <h1>{product.name}</h1>
        <p className={product.stock > 0 ? 'detail-stock' : 'detail-stock sold-out'}>{product.stock > 0 ? `${product.stock} in stock` : 'Currently out of stock'}</p>
        <div className="detail-price"><strong>{money(product.price)}</strong>{product.salePrice !== null && product.salePrice >= 0 && product.salePrice < product.regularPrice && <del>{money(product.regularPrice)}</del>}<small>Inclusive of all taxes</small></div>
        {product.shortDescription && <p className="detail-short">{product.shortDescription}</p>}
        <div className="spec-grid">{[
          ['Material', product.material], ['Finish / color', product.color], ['Dimensions', product.size],
          ['Shape', product.shape], ['Width', product.width], ['Height', product.height],
          ['Depth', product.depth], ['Photo size', product.photoSize], ['Frame width', product.frameWidth],
          ['Orientation', product.orientation], ['Diameter', product.diameter],
        ].filter(([, value]) => value).map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
        {product.fullDescription && <div className="long-description"><h2>About this piece</h2><p>{product.fullDescription}</p></div>}
        {product.careInstructions && <div className="long-description"><h2>Care instructions</h2><p>{product.careInstructions}</p></div>}
        <button className="button button-dark button-wide" disabled={product.stock <= 0} onClick={() => addToCart(product)}>{product.stock > 0 ? 'Add to bag' : 'Currently unavailable'}</button>
        <p className="delivery-note">Cash on Delivery · Protective packaging · Delivery across Pakistan</p>
        {product.mountingInfo && <p className="delivery-note">{product.mountingInfo}</p>}
        <a className="text-link" href={whatsapp} target="_blank" rel="noreferrer">Ask us about this item on WhatsApp ↗</a>
      </div>
    </section>
    {related.length > 0 && <section className="section-wrap related-products"><div className="section-head"><div><p className="eyebrow">You may also like</p><h2>Related pieces</h2></div></div><ProductGrid products={related} addToCart={addToCart} /> </section>}
  </div>;
}

export function ContactPage({ settings }) {
  const whatsapp = String(settings?.whatsapp || '').replace(/\D/g, '');
  const message = encodeURIComponent(
    'Hello, I would like to ask about custom-size picture framing or mirror dimensions. My measurements are:',
  );
  usePageMetadata(CONTACT_SEO.title, CONTACT_SEO.description, {
    indexingEnabled: settings?.searchIndexingEnabled,
  });

  return <div className="page-wrap">
    <PageTitle
      kicker="Contact the workshop"
      title="Custom Picture Framing & Mirror Enquiries"
      copy="Ask about custom-size framing or mirror dimensions, and share your measurements for a tailored estimate."
    />
    <section className="editorial-split">
      <div className="split-copy">
        <p className="eyebrow">Karachi workshop</p>
        <h2>Discuss a custom-size frame</h2>
        <p>Contact the workshop with your artwork measurements or mirror dimensions to ask about a tailored estimate. Product pages show the specifications of each listed item; custom sizing is an enquiry, not a feature of every product.</p>
        {settings?.address && <p>{settings.address}</p>}
        {whatsapp && <a className="button button-dark" href={`https://wa.me/${whatsapp}?text=${message}`} target="_blank" rel="noopener noreferrer">Ask on WhatsApp ↗</a>}
        {settings?.phone && <p><a href={`tel:${settings.phone.replace(/[^\d+]/g, '')}`}>{settings.phone}</a></p>}
        {settings?.email && <p><a href={`mailto:${settings.email}`}>{settings.email}</a></p>}
      </div>
    </section>
  </div>;
}

function useCartProducts() {
  const { cart } = useCart();
  const [products, setProducts] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    getAllPublicProducts().then((rows) => { if (active) setProducts(rows); }).catch((reason) => { if (active) setError(reason.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [cart]);
  const lines = useMemo(() => cart.map((line) => ({
    ...line,
    product: products.find((product) => String(product.id) === line.id),
  })), [cart, products]);
  return { products, lines, error, loading };
}

export function CartPage({ settings }) {
  const cart = useCart();
  const { lines, error, loading } = useCartProducts();
  const subtotal = lines.reduce((sum, line) => sum + (line.product?.price || 0) * line.quantity, 0);
  if (loading) return <Loading label="Checking current prices and stock…" />;
  return <div className="page-wrap">
    <PageTitle kicker="Your selection" title="Shopping bag" copy={`${cart.count} item${cart.count === 1 ? '' : 's'} selected`} />
    {error && <Notice>{error}</Notice>}
    {!lines.length ? <div className="empty-state"><h2>Your bag is waiting</h2><p>Explore the collection and add something made for your space.</p><Link className="button button-dark" to="/shop">Continue shopping</Link></div> : <div className="cart-layout">
      <div className="cart-items">{lines.map(({ id, quantity, product }) => product ? <article className="cart-item" key={id}>
        <Link className="cart-item-image" to={`/product/${product.slug}`}>{imageUrl(product.primaryImage) && <img src={imageUrl(product.primaryImage)} alt={product.name} />}</Link>
        <div className="cart-item-copy"><p className="eyebrow">{product.category?.name} · {product.sku}</p><h2><Link to={`/product/${product.slug}`}>{product.name}</Link></h2><p>{money(product.price)} each</p><div className="quantity-control"><button aria-label="Decrease quantity" onClick={() => cart.updateQuantity(id, quantity - 1, product.stock)}>−</button><span>{quantity}</span><button aria-label="Increase quantity" disabled={quantity >= product.stock} onClick={() => cart.updateQuantity(id, quantity + 1, product.stock)}>+</button></div></div>
        <div className="cart-line-total"><strong>{money(product.price * quantity)}</strong><button className="text-button danger-text" onClick={() => cart.removeFromCart(id)}>Remove</button></div>
      </article> : <article className="cart-item missing-item" key={id}><div><h2>Item no longer available</h2><p>Remove it from your bag to continue.</p></div><button className="text-button danger-text" onClick={() => cart.removeFromCart(id)}>Remove</button></article>)}</div>
      <aside className="order-summary"><h2>Order summary</h2><div className="summary-row"><span>Subtotal</span><strong>{money(subtotal)}</strong></div><p className="muted-copy">Delivery is calculated for your city at checkout. Free delivery above {money(settings?.freeDeliveryThreshold ?? 5000)}.</p><div className="summary-row summary-total"><span>Total before delivery</span><strong>{money(subtotal)}</strong></div><Link className="button button-dark button-wide" to="/checkout">Continue to checkout</Link><Link className="text-link" to="/shop">← Continue shopping</Link></aside>
    </div>}
  </div>;
}

export function CheckoutPage({ settings }) {
  const cart = useCart();
  const { lines, error: cartError, loading } = useCartProducts();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const subtotal = lines.reduce((sum, line) => sum + (line.product?.price || 0) * line.quantity, 0);
  const [form, setForm] = useState({
    fullName: user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : '',
    phone: user?.phone || '', email: user?.email || '', addressLine: user?.address || '',
    area: user?.area || '', city: user?.city || 'Karachi', postalCode: user?.postalCode || '', deliveryNotes: '',
  });
  useEffect(() => {
    if (!user) return;
    setForm((current) => ({
      ...current,
      fullName: current.fullName || `${user.firstName || ''} ${user.lastName || ''}`.trim(),
      phone: current.phone || user.phone || '',
      email: current.email || user.email || '',
      addressLine: current.addressLine || user.address || '',
      area: current.area || user.area || '',
      city: current.city || user.city || 'Karachi',
      postalCode: current.postalCode || user.postalCode || '',
    }));
  }, [user]);
  const selectedRate = settings?.cityRates?.find((rate) => rate.isActive && rate.city.toLowerCase() === form.city.toLowerCase());
  const deliveryFee = subtotal >= (settings?.freeDeliveryThreshold || 5000) ? 0 : selectedRate?.fee ?? settings?.deliveryFee ?? 250;
  const setField = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    if (lines.some((line) => !line.product)) return setNotice('Remove unavailable items from your bag before placing the order.');
    if (lines.some((line) => line.quantity > line.product.stock)) return setNotice('Stock changed for one or more items. Update your bag quantities before placing the order.');
    setBusy(true);
    setNotice('');
    try {
      let checkoutToken = sessionStorage.getItem('nfc-checkout-token');
      if (!checkoutToken) {
        checkoutToken = crypto.randomUUID();
        sessionStorage.setItem('nfc-checkout-token', checkoutToken);
      }
      const { order } = await api('/orders', {
        method: 'POST',
        body: JSON.stringify({
          checkoutToken,
          items: lines.map((line) => ({ productId: line.id, quantity: line.quantity })),
          ...form,
        }),
      });
      sessionStorage.removeItem('nfc-checkout-token');
      sessionStorage.setItem('nfc-last-order', JSON.stringify(order));
      cart.clearCart();
      navigate(`/order/${encodeURIComponent(order.orderNumber)}`, { state: { order } });
    } catch (reason) {
      setNotice(reason.message);
    } finally { setBusy(false); }
  };
  if (loading) return <Loading label="Rechecking your cart…" />;
  return <div className="page-wrap">
    <PageTitle kicker="Cash on Delivery" title="Shipping & checkout" copy="Delivery and order totals are confirmed securely by the store." />
    <Notice>{cartError || notice}</Notice>
    {!lines.length ? <div className="empty-state"><h2>Your bag is empty</h2><Link className="button button-dark" to="/shop">Explore the collection</Link></div> : <form className="checkout-layout" onSubmit={submit}>
      <div className="checkout-fields">
        <section className="form-panel"><h2>1. Customer contact</h2>
          <label>Full name<input name="fullName" required minLength="2" maxLength="150" value={form.fullName} onChange={setField} autoComplete="name" /></label>
          <div className="form-two"><label>Mobile / WhatsApp number<input name="phone" required minLength="7" maxLength="40" value={form.phone} onChange={setField} autoComplete="tel" /></label><label>Email address<input name="email" required type="email" value={form.email} onChange={setField} autoComplete="email" /></label></div>
        </section>
        <section className="form-panel"><h2>2. Delivery address in Pakistan</h2>
          <label>Street / house / apartment<input name="addressLine" required minLength="4" maxLength="1500" value={form.addressLine} onChange={setField} autoComplete="street-address" /></label>
          <div className="form-three"><label>Area / colony<input name="area" value={form.area} onChange={setField} maxLength="150" /></label><label>City<select name="city" value={form.city} onChange={setField} required><option value="Karachi">Karachi</option>{(settings?.cityRates || []).filter((rate) => rate.isActive).map((rate) => <option key={rate.city} value={rate.city}>{rate.city}</option>)}<option value="Other City">Other City</option></select></label><label>Postal code<input name="postalCode" value={form.postalCode} onChange={setField} maxLength="20" /></label></div>
          <label>Delivery notes (optional)<textarea name="deliveryNotes" rows="3" maxLength="1000" value={form.deliveryNotes} onChange={setField} /></label>
        </section>
        <section className="form-panel payment-panel"><h2>3. Payment method</h2><p><strong>Cash on Delivery</strong> — Pay in Pakistani Rupees to the courier on arrival.</p></section>
      </div>
      <aside className="order-summary"><h2>Your order</h2>{lines.map((line) => line.product && <div className="summary-row" key={line.id}><span>{line.quantity} × {line.product.name}</span><strong>{money(line.product.price * line.quantity)}</strong></div>)}<hr /><div className="summary-row"><span>Subtotal</span><strong>{money(subtotal)}</strong></div><div className="summary-row"><span>Delivery ({form.city})</span><strong>{deliveryFee ? money(deliveryFee) : 'Free'}</strong></div><div className="summary-row summary-total"><span>Total</span><strong>{money(subtotal + deliveryFee)}</strong></div><button className="button button-dark button-wide" type="submit" disabled={busy || lines.some((line) => !line.product)}>{busy ? 'Placing order…' : 'Place COD order'}</button><p className="muted-copy">Your payment, stock and order totals are revalidated by the server before confirmation.</p></aside>
    </form>}
  </div>;
}

function TrackForm({ initialNumber = '' }) {
  const [orderNumber, setOrderNumber] = useState(initialNumber);
  const [contact, setContact] = useState('');
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const result = await api(`/orders/${encodeURIComponent(orderNumber.trim())}/track?contact=${encodeURIComponent(contact.trim())}`);
      setOrder(result.order);
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  };
  return <div className="track-layout">
    <form className="form-panel track-form" onSubmit={submit}><h2>Find your order</h2><p>Enter the order number and the email or phone used at checkout.</p><label>Order number<input required value={orderNumber} onChange={(event) => setOrderNumber(event.target.value)} /></label><label>Phone or email<input required value={contact} onChange={(event) => setContact(event.target.value)} /></label><Notice>{error}</Notice><button className="button button-dark" disabled={busy}>{busy ? 'Checking…' : 'Track order'}</button></form>
    {order && <OrderSummary order={order} />}
  </div>;
}

function OrderSummary({ order }) {
  return <section className="form-panel order-result"><p className="eyebrow">Order {order.orderNumber}</p><h2>{order.status}</h2><p>Placed {new Date(order.createdAt).toLocaleDateString()}</p><div className="summary-row"><span>Delivery to</span><strong>{order.city}</strong></div><div className="summary-row"><span>Total</span><strong>{money(order.grandTotal)}</strong></div><div className="order-lines">{order.items?.map((item, index) => <p key={`${item.sku}-${index}`}>{item.quantity} × {item.productName} · {money(item.lineTotal)}</p>)}</div><p className="muted-copy">Payment: Cash on Delivery</p></section>;
}

export function OrderPage() {
  const { orderNumber } = useParams();
  const [savedOrder, setSavedOrder] = useState(() => {
    try {
      const order = JSON.parse(sessionStorage.getItem('nfc-last-order') || 'null');
      return order?.orderNumber === orderNumber ? order : null;
    } catch { return null; }
  });
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (savedOrder) return;
    setError('');
  }, [orderNumber]);
  const lookup = async (event) => {
    event.preventDefault(); setError('');
    try {
      const result = await api(`/orders/${encodeURIComponent(orderNumber)}/track?contact=${encodeURIComponent(contact.trim())}`);
      setSavedOrder(result.order);
    } catch (reason) { setError(reason.message); }
  };
  return <div className="page-wrap narrow-wrap">
    {savedOrder ? <><div className="success-mark">✓</div><PageTitle kicker="Order received" title="Thank you for your order" copy="Your COD order has been recorded. The shop will contact you to confirm delivery." /><OrderSummary order={savedOrder} /><Link className="button button-dark" to="/shop">Continue shopping</Link></> : <>
      <PageTitle kicker="Order confirmation" title={`Order ${orderNumber}`} copy="For privacy, enter the phone or email used during checkout to view its details." />
      <form className="form-panel" onSubmit={lookup}><label>Phone or email<input required value={contact} onChange={(event) => setContact(event.target.value)} /></label><Notice>{error}</Notice><button className="button button-dark">View order</button></form>
    </>}
  </div>;
}

export function TrackOrderPage() {
  return <div className="page-wrap"><PageTitle kicker="Delivery updates" title="Track your order" copy="Look up an order using its order number and the contact details supplied at checkout." /><TrackForm /></div>;
}

export function LoginPage() {
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const submit = async (event) => {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const result = await api('/auth/login', { method: 'POST', body: JSON.stringify(form) });
      setUser(result.user);
      navigate(result.user.role === 'admin' ? '/admin' : '/account/orders');
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  };
  return <div className="auth-page"><form className="form-panel auth-panel" onSubmit={submit}><p className="eyebrow">Welcome back</p><h1>Sign in</h1><Notice>{error}</Notice><label>Email address<input autoComplete="email" required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label><label>Password<input autoComplete="current-password" required type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></label><button className="button button-dark button-wide" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button><div className="auth-links"><Link to="/account/register">Create an account</Link><Link to="/account/reset">Forgot password?</Link></div></form></div>;
}

export function RegisterPage() {
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const submit = async (event) => {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const result = await api('/auth/register', { method: 'POST', body: JSON.stringify(form) });
      setUser(result.user); navigate('/account/orders');
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  };
  return <div className="auth-page"><form className="form-panel auth-panel" onSubmit={submit}><p className="eyebrow">Join the collection</p><h1>Create an account</h1><Notice>{error}</Notice><div className="form-two"><label>First name<input required autoComplete="given-name" maxLength="150" value={form.firstName} onChange={(event) => setForm({ ...form, firstName: event.target.value })} /></label><label>Last name<input autoComplete="family-name" maxLength="150" value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} /></label></div><label>Email address<input required type="email" autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label><label>Password<input required type="password" minLength="10" autoComplete="new-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /><small>Use at least 10 characters.</small></label><button className="button button-dark button-wide" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button><Link to="/account/login">Already registered? Sign in</Link></form></div>;
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const request = async (event) => {
    event.preventDefault(); setError(''); setMessage(''); setBusy(true);
    try {
      const result = await api('/auth/password-reset/request', { method: 'POST', body: JSON.stringify({ email }) });
      setMessage(result.message);
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  };
  const complete = async (event) => {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const result = await api('/auth/password-reset/complete', { method: 'POST', body: JSON.stringify({ token, password }) });
      setUser(result.user); navigate(result.user.role === 'admin' ? '/admin' : '/account/orders');
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  };
  return <div className="auth-page"><form className="form-panel auth-panel" onSubmit={token ? complete : request}><p className="eyebrow">Account access</p><h1>{token ? 'Choose a new password' : 'Reset your password'}</h1><p>{token ? 'Choose a new password to restore access to your account.' : 'We will email a time-limited reset link to the address on your account.'}</p><Notice>{error}</Notice>{message && <Notice tone="success">{message}</Notice>}{token ? <label>New password<input required type="password" minLength="10" maxLength="128" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label> : <label>Email address<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} /><small>Without SMTP in local development, instructions are saved under server/.data/email-previews.</small></label>}<button className="button button-dark button-wide" disabled={busy}>{busy ? 'Please wait…' : token ? 'Set new password' : 'Send reset link'}</button><Link to="/account/login">Back to sign in</Link></form></div>;
}

export function AccountOrders() {
  const { user, authChecked } = useAuth();
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!user) return;
    api('/account/orders').then(({ orders: result }) => setOrders(result)).catch((reason) => setError(reason.message));
  }, [user]);
  if (!authChecked) return <Loading />;
  if (!user) return <div className="page-wrap"><PageTitle kicker="Your account" title="Sign in to view your orders" /><Link className="button button-dark" to="/account/login">Sign in</Link></div>;
  return <div className="page-wrap"><PageTitle kicker={`Hello, ${user.firstName || user.email}`} title="Your orders" copy="Orders placed while signed in appear here. Guest orders can be viewed using order tracking."><Link className="button button-outline" to="/account/profile">Profile & delivery address</Link></PageTitle><Notice>{error}</Notice>{orders.length ? <div className="order-list">{orders.map((order) => <Link className="order-row" key={order.id} to={`/order/${order.orderNumber}`}><div><strong>{order.orderNumber}</strong><span>{new Date(order.createdAt).toLocaleDateString()} · {order.items.length} item(s)</span></div><span className="status-pill">{order.status}</span><strong>{money(order.grandTotal)}</strong></Link>)}</div> : <div className="empty-state"><h2>No account orders yet</h2><p>Your guest orders can be tracked using the order number and checkout contact details.</p><Link className="button button-dark" to="/shop">Explore the collection</Link></div>}</div>;
}

const emptyCustomerProfile = {
  firstName: '', lastName: '', phone: '', address: '', area: '', city: '', postalCode: '',
};

export function AccountProfile() {
  const { user, setUser, authChecked } = useAuth();
  const [form, setForm] = useState(emptyCustomerProfile);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    api('/account/profile')
      .then(({ user: profile }) => setForm(Object.fromEntries(Object.keys(emptyCustomerProfile).map((key) => [key, profile[key] || '']))))
      .catch((reason) => setError(reason.message))
      .finally(() => setLoading(false));
  }, [user?.id]);

  const setField = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const { user: profile } = await api('/account/profile', { method: 'PUT', body: JSON.stringify(form) });
      setForm(Object.fromEntries(Object.keys(emptyCustomerProfile).map((key) => [key, profile[key] || ''])));
      setUser(profile);
      setSuccess('Your profile and delivery address have been saved.');
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  };

  if (!authChecked) return <Loading label="Checking your account…" />;
  if (!user) return <div className="page-wrap"><PageTitle kicker="Your account" title="Sign in to manage your profile" /><Link className="button button-dark" to="/account/login">Sign in</Link></div>;
  if (loading) return <Loading label="Loading your profile…" />;

  return <div className="page-wrap narrow-wrap">
    <PageTitle kicker="Your account" title="Profile & delivery address" copy="Save your contact details and default address for a faster checkout." />
    <form className="form-panel auth-panel" onSubmit={submit}>
      <Notice>{error}</Notice>
      {success && <Notice tone="success">{success}</Notice>}
      <p><strong>{user.email}</strong><small> Sign-in email</small></p>
      <div className="form-two">
        <label>First name<input name="firstName" required maxLength="150" autoComplete="given-name" value={form.firstName} onChange={setField} /></label>
        <label>Last name<input name="lastName" maxLength="150" autoComplete="family-name" value={form.lastName} onChange={setField} /></label>
      </div>
      <label>Mobile / WhatsApp number<input name="phone" maxLength="40" autoComplete="tel" value={form.phone} onChange={setField} /></label>
      <label>Default street / house / apartment<input name="address" maxLength="1500" autoComplete="street-address" value={form.address} onChange={setField} /></label>
      <div className="form-three">
        <label>Area / colony<input name="area" maxLength="150" value={form.area} onChange={setField} /></label>
        <label>City<input name="city" maxLength="100" autoComplete="address-level2" value={form.city} onChange={setField} /></label>
        <label>Postal code<input name="postalCode" maxLength="20" autoComplete="postal-code" value={form.postalCode} onChange={setField} /></label>
      </div>
      <button className="button button-dark button-wide" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
      <Link to="/account/orders">View your orders</Link>
    </form>
  </div>;
}
