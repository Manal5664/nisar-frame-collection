import { Link } from 'react-router-dom';
import { imageUrl, money } from './api.js';

export function ProductCard({ product, addToCart, compact = false }) {
  const image = product.primaryImage || product.images?.find((item) => item.isPrimary) || product.images?.[0];
  return (
    <article className={`product-card${compact ? ' product-card-compact' : ''}`}>
      <Link className="product-card-image" to={`/product/${product.slug}`}>
        {imageUrl(image) ? <img src={imageUrl(image)} alt={image?.altText || product.name} loading="lazy" /> : <span className="image-fallback">Nisar's Frame Collection</span>}
        {product.stock <= 0 && <span className="badge badge-out">Out of stock</span>}
        {product.isBestSeller && <span className="badge badge-dark">Best seller</span>}
      </Link>
      <div className="product-card-copy">
        <p className="eyebrow">{product.category?.name || product.productType}</p>
        <h3><Link to={`/product/${product.slug}`}>{product.name}</Link></h3>
        <div className="product-price">
          <strong>{money(product.price ?? product.regularPrice)}</strong>
          {product.salePrice !== null && product.salePrice >= 0 && product.salePrice < product.regularPrice && <del>{money(product.regularPrice)}</del>}
        </div>
        {!compact && <p className="stock-copy">{product.stock > 0 ? `${product.stock} in stock` : 'Currently unavailable'}</p>}
        <button className="button button-dark button-wide" type="button" disabled={product.stock <= 0} onClick={() => addToCart(product)}>
          {product.stock > 0 ? 'Add to bag' : 'Out of stock'} <span aria-hidden="true">+</span>
        </button>
      </div>
    </article>
  );
}

export function ProductGrid({ products, addToCart, empty = 'No products match these filters.' }) {
  if (!products.length) return <div className="empty-state"><h2>Nothing here just yet</h2><p>{empty}</p></div>;
  return <div className="product-grid">{products.map((product) => <ProductCard key={product.id || product._id} product={product} addToCart={addToCart} />)}</div>;
}

export function PageTitle({ kicker, title, copy, children }) {
  return <section className="page-title"><div><p className="eyebrow">{kicker}</p><h1>{title}</h1>{copy && <p>{copy}</p>}</div>{children}</section>;
}

export function Notice({ children, tone = 'error' }) {
  return children ? <div className={`notice notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</div> : null;
}
