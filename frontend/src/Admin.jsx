import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, imageUrl, money } from './api.js';
import { Notice, PageTitle, ProductCard } from './components.jsx';
import { useAuth } from './contexts.jsx';
import { CATEGORY_PRESETS } from './seo-content.js';

const orderStatuses = ['PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED'];

function AdminLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const { user } = await api('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      if (user.role !== 'admin') {
        await api('/auth/logout', { method: 'POST' });
        throw new Error('This account does not have administrator access.');
      }
      setUser(user); navigate('/admin', { replace: true });
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  };
  return <div className="auth-page admin-auth"><form className="form-panel auth-panel" onSubmit={submit}><p className="eyebrow">Store management</p><h1>Administrator sign in</h1><Notice>{error}</Notice><label>Email<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label><label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label><button className="button button-dark button-wide" disabled={busy}>{busy ? 'Signing in…' : 'Sign in securely'}</button><Link to="/account/reset">Reset password</Link></form></div>;
}

function AdminLayout({ children }) {
  const { user, signOut } = useAuth();
  return <div className="admin-shell"><aside className="admin-sidebar"><Link className="admin-brand" to="/admin">Nisar’s<br />Frame Collection</Link><nav>
    <NavLink end to="/admin">Overview</NavLink>
    <NavLink to="/admin/products">Products</NavLink>
    <NavLink to="/admin/categories">Categories</NavLink>
    <NavLink to="/admin/orders">Orders</NavLink>
    <NavLink to="/admin/inventory">Inventory</NavLink>
    <NavLink to="/admin/customers">Customers</NavLink>
    <NavLink to="/admin/settings">Store settings</NavLink>
  </nav><div className="admin-sidebar-bottom"><span>{user?.email}</span><button onClick={signOut}>Sign out</button><Link to="/">View storefront ↗</Link></div></aside><div className="admin-content">{children}</div></div>;
}

function useAdminData(path, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const reload = () => {
    setLoading(true);
    api(path).then((result) => { setData(result); setError(''); }).catch((reason) => setError(reason.message)).finally(() => setLoading(false));
  };
  useEffect(reload, deps);
  return { data, error, loading, reload, setData };
}

function AdminHome() {
  const { data, error, loading } = useAdminData('/admin/summary', []);
  if (loading) return <p className="loading-state">Loading store metrics…</p>;
  if (error) return <Notice>{error}</Notice>;
  const summary = data || {};
  return <><PageTitle kicker="Store operations" title="Dashboard overview" copy="Live catalogue, order and stock metrics." /><div className="metric-grid">
    {[['Today’s orders', summary.ordersToday], ['Pending orders', summary.pendingOrders], ['Store revenue', money(summary.revenue)], ['Low-stock products', summary.lowStock], ['Active products', summary.products], ['Customers', summary.customers], ['Categories', summary.categories]].map(([label, value]) => <article className="metric-card" key={label}><span>{label}</span><strong>{value ?? 0}</strong></article>)}
  </div><div className="admin-panel"><div className="admin-panel-head"><h2>Recent orders</h2><Link to="/admin/orders">View all →</Link></div>{summary.recentOrders?.length ? <div className="table-scroll"><table><thead><tr><th>Order</th><th>Customer</th><th>City</th><th>Total</th><th>Status</th></tr></thead><tbody>{summary.recentOrders.map((order) => <tr key={order.id}><td><Link to="/admin/orders">{order.orderNumber}</Link></td><td>{order.fullName}</td><td>{order.city}</td><td>{money(order.grandTotal)}</td><td><span className="status-pill">{order.status}</span></td></tr>)}</tbody></table></div> : <p className="muted-copy">No orders have been placed yet.</p>}</div></>;
}

function AdminProducts() {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('active');
  const [products, setProducts] = useState([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(true);
  const load = async () => {
    setLoading(true);
    try {
      const { products: rows } = await api(`/admin/products?q=${encodeURIComponent(query)}&status=${status}`);
      setProducts(rows);
      setError('');
    } catch (reason) { setError(reason.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [query, status]);
  const remove = async (product) => {
    if (!window.confirm(`Delete “${product.name}”? This archives it from the shop and sitemap. Historical orders and image files will be preserved.`)) return;
    setError('');
    setSuccess('');
    try {
      await api(`/admin/products/${product.id}`, { method: 'DELETE' });
      setSuccess(`“${product.name}” was archived. Historical orders and images remain intact.`);
      await load();
    } catch (reason) { setError(reason.message); }
  };
  return <><PageTitle kicker="Catalogue" title="Products" copy="Manage products, prices, stock and product photography."><Link className="button button-dark" to="/admin/products/new">Add product</Link></PageTitle><div className="admin-toolbar"><label>Search products<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or SKU" /></label><label>Show<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="active">Active products</option><option value="archived">Archived products</option><option value="all">All products</option></select></label></div><Notice>{error}</Notice><Notice tone="success">{success}</Notice>{loading ? <p className="loading-state">Loading products…</p> : products.length ? <div className="admin-table-wrap"><table><thead><tr><th>Product</th><th>SKU</th><th>Category</th><th>Price</th><th>Stock</th><th>Status</th><th>Actions</th></tr></thead><tbody>{products.map((product) => <tr key={product.id}><td><Link className="admin-product-name" to={`/admin/products/${product.id}`}>{imageUrl(product.primaryImage) && <img src={imageUrl(product.primaryImage)} alt="" />}{product.name}</Link></td><td>{product.sku}</td><td>{product.category?.name}</td><td>{money(product.price)}</td><td>{product.stock}</td><td>{product.isActive ? 'Published' : 'Archived'}</td><td><Link to={`/admin/products/${product.id}`}>Edit</Link> · <button className="text-button danger-text" disabled={!product.isActive} onClick={() => remove(product)}>Delete</button></td></tr>)}</tbody></table></div> : <div className="empty-state"><h2>No products found</h2><p>{status === 'archived' ? 'No archived products match this search.' : 'Add a product or adjust the search and filter.'}</p></div>}</>;
}

const createProductForm = () => ({
  name: '', category: '', sellingPrice: '', listPrice: '', slug: '', sku: '', productType: '',
  keywordsText: '',
  shortDescription: '', fullDescription: '', stock: '0', lowStockThreshold: '3',
  material: '', color: '', size: '', shape: '', width: '', height: '', depth: '',
  photoSize: '', frameWidth: '', orientation: '', diameter: '', mountingInfo: '',
  careInstructions: '', seoTitle: '', seoDescription: '', isActive: true,
  isFeatured: false, isBestSeller: false, isNewArrival: false, images: [],
});

function productToForm(product) {
  const onSale = product.salePrice !== null && product.salePrice >= 0 && product.salePrice < product.regularPrice;
  return {
    ...createProductForm(),
    ...product,
    keywordsText: (product.keywords || []).join(', '),
    category: product.category?.id || String(product.category || ''),
    slug: product.slug || '',
    sku: product.sku || '',
    sellingPrice: String(onSale ? product.salePrice : product.regularPrice),
    listPrice: onSale ? String(product.regularPrice) : '',
    stock: String(product.stock ?? 0),
    lowStockThreshold: String(product.lowStockThreshold ?? 3),
  };
}

function buildProductPayload(form, original, editing) {
  const payload = {};
  const keywords = String(form.keywordsText || '').split(',').map((value) => value.trim()).filter(Boolean);
  if (!editing) {
    payload.name = form.name.trim();
    payload.category = form.category;
    const sellingPrice = Number(form.sellingPrice);
    const listPrice = form.listPrice.trim() ? Number(form.listPrice) : null;
    payload.regularPrice = listPrice !== null && listPrice > sellingPrice ? listPrice : sellingPrice;
    payload.salePrice = listPrice !== null && listPrice > sellingPrice ? sellingPrice : null;
    payload.stock = form.stock === '' ? 0 : Number(form.stock);
    payload.isActive = Boolean(form.isActive);
    payload.isFeatured = Boolean(form.isFeatured);
    payload.isBestSeller = Boolean(form.isBestSeller);
    payload.isNewArrival = Boolean(form.isNewArrival);
    if (form.sku.trim()) payload.sku = form.sku.trim();
    if (form.productType) payload.productType = form.productType;
    if (keywords.length) payload.keywords = keywords;
  } else {
    for (const key of ['name', 'category']) {
      const value = key === 'name' ? form.name.trim() : form.category;
      if (value !== original[key]) payload[key] = value;
    }
    if (form.sellingPrice !== original.sellingPrice || form.listPrice !== original.listPrice) {
      const sellingPrice = Number(form.sellingPrice);
      const listPrice = form.listPrice.trim() ? Number(form.listPrice) : null;
      payload.regularPrice = listPrice !== null && listPrice > sellingPrice ? listPrice : sellingPrice;
      payload.salePrice = listPrice !== null && listPrice > sellingPrice ? sellingPrice : null;
    }
    if (form.sku.trim() && form.sku.trim() !== original.sku) payload.sku = form.sku.trim();
    if (form.productType !== original.productType) payload.productType = form.productType;
    if (form.keywordsText !== original.keywordsText) payload.keywords = keywords;
  }
  const optionalFields = [
    'shortDescription', 'fullDescription', 'stock', 'lowStockThreshold', 'material', 'color',
    'size', 'shape', 'width', 'height', 'depth', 'photoSize', 'frameWidth', 'orientation',
    'diameter', 'mountingInfo', 'careInstructions', 'seoTitle', 'seoDescription', 'isActive',
    'isFeatured', 'isBestSeller', 'isNewArrival',
  ];
  for (const key of optionalFields) {
    if (editing) {
      if (form[key] === original[key]) continue;
      if (key === 'stock' || key === 'lowStockThreshold') {
        payload[key] = form[key] === '' ? 0 : Number(form[key]);
      } else {
        payload[key] = form[key];
      }
    } else if (['stock', 'isActive', 'isFeatured', 'isBestSeller', 'isNewArrival'].includes(key)
      || (form[key] !== '' && form[key] !== undefined)) {
      payload[key] = key === 'stock' || key === 'lowStockThreshold'
        ? (form[key] === '' ? 0 : Number(form[key]))
        : form[key];
    }
  }
  return payload;
}

function ProductForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [categories, setCategories] = useState([]);
  const [form, setForm] = useState(null);
  const [original, setOriginal] = useState(null);
  const [files, setFiles] = useState([]);
  const [previews, setPreviews] = useState([]);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  useEffect(() => {
    if (location.state?.productMessage) setSuccess(location.state.productMessage);
  }, [location.state]);
  useEffect(() => {
    let active = true;
    setForm(null);
    setOriginal(null);
    setError('');
    setSuccess('');
    setFiles([]);
    api('/admin/categories').then(({ categories: rows }) => { if (active) setCategories(rows); }).catch((reason) => { if (active) setError(reason.message); });
    if (!id) {
      const empty = createProductForm();
      setForm(empty);
      return () => { active = false; };
    }
    api(`/admin/products/${id}`).then(({ product }) => {
      if (!active) return;
      const values = productToForm(product);
      setForm(values);
      setOriginal(values);
    }).catch((reason) => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [id]);
  useEffect(() => {
    const currentPreviews = files.map((file) => ({ file, url: URL.createObjectURL(file) }));
    setPreviews(currentPreviews);
    return () => currentPreviews.forEach((preview) => URL.revokeObjectURL(preview.url));
  }, [files]);
  const setField = (event) => {
    const { name, value, type, checked } = event.target;
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
    setFieldErrors((current) => ({ ...current, [name]: '' }));
    setError('');
    setSuccess('');
  };
  const validateForm = () => {
    const errors = {};
    if (!form.name.trim()) errors.name = 'Enter a product name.';
    if (!form.category) errors.category = 'Choose a category.';
    const sellingPrice = Number(form.sellingPrice);
    if (form.sellingPrice === '' || !Number.isFinite(sellingPrice) || sellingPrice < 0 || sellingPrice > 1000000000) {
      errors.sellingPrice = 'Enter a valid nonnegative selling price.';
    }
    if (form.listPrice !== '') {
      const listPrice = Number(form.listPrice);
      if (!Number.isFinite(listPrice) || listPrice < 0 || listPrice > 1000000000 || listPrice <= sellingPrice) {
        errors.listPrice = 'The list price must be greater than the selling price.';
      }
    }
    for (const key of ['stock', 'lowStockThreshold']) {
      if (form[key] !== '' && (!Number.isInteger(Number(form[key])) || Number(form[key]) < 0 || Number(form[key]) > 100000)) {
        errors[key] = 'Enter a whole number between 0 and 100,000.';
      }
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };
  const submit = async (event) => {
    event.preventDefault();
    if (submitting.current || !form || !validateForm()) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const payload = buildProductPayload(form, original || form, Boolean(id));
      if (id && !files.length && !Object.keys(payload).length) {
        setSuccess('There are no product changes to save.');
        return;
      }
      let body = JSON.stringify(payload);
      if (files.length) {
        body = new FormData();
        Object.entries(payload).forEach(([key, value]) => body.append(key, value === null ? '' : String(value)));
        files.forEach((file) => body.append('images', file));
      }
      const result = await api(id ? `/admin/products/${id}` : '/admin/products', {
        method: id ? 'PATCH' : 'POST',
        body,
      });
      const values = productToForm(result.product);
      setForm(values);
      setOriginal(values);
      setFiles([]);
      setFileInputKey((current) => current + 1);
      if (id) setSuccess('Product changes saved.');
      else navigate(`/admin/products/${result.product.id}`, {
        replace: true,
        state: { productMessage: 'Product created successfully.' },
      });
    } catch (reason) { setError(reason.message); }
    finally { submitting.current = false; setBusy(false); }
  };
  const deleteImage = async (image) => {
    if (!window.confirm('Remove this image from the product? The stored file will be retained for historical order references.')) return;
    try {
      const { product } = await api(`/admin/products/${id}/images/${image._id}`, { method: 'DELETE' });
      setForm((current) => ({ ...current, images: product.images }));
      setOriginal((current) => current ? { ...current, images: product.images } : current);
      setSuccess('Image removed from this product; its file remains available to historical orders.');
    } catch (reason) { setError(reason.message); }
  };
  if (!form) return <p className="loading-state">Loading product…</p>;
  return <><PageTitle kicker="Catalogue management" title={id ? 'Edit product' : 'Add product'} copy="Only name, category and selling price are required; existing order history is preserved." /><form className="admin-form" onSubmit={submit} noValidate><Notice>{error}</Notice><Notice tone="success">{success}</Notice>
    <section className="admin-panel"><h2>Product essentials</h2><p className="muted-copy">Fields marked Required must be completed. New product URLs and SKU values are generated automatically.</p><div className="admin-form-grid">
      <label className="admin-required">Product name <span>Required</span><input name="name" maxLength="255" aria-required="true" aria-invalid={Boolean(fieldErrors.name)} aria-describedby={fieldErrors.name ? 'product-name-error' : undefined} value={form.name} onChange={setField} />{fieldErrors.name && <small className="field-error" id="product-name-error">{fieldErrors.name}</small>}</label>
      <label className="admin-required">Category <span>Required</span><select name="category" aria-required="true" aria-invalid={Boolean(fieldErrors.category)} aria-describedby={fieldErrors.category ? 'product-category-error' : undefined} value={form.category} onChange={setField}><option value="">Choose category</option>{categories.filter((category) => category.isActive !== false).map((category) => <option value={category._id} key={category._id}>{category.name}</option>)}</select>{fieldErrors.category && <small className="field-error" id="product-category-error">{fieldErrors.category}</small>}</label>
      <label className="admin-required">Selling price (PKR) <span>Required</span><input name="sellingPrice" type="number" min="0" max="1000000000" step="0.01" aria-required="true" aria-invalid={Boolean(fieldErrors.sellingPrice)} aria-describedby={fieldErrors.sellingPrice ? 'product-price-error' : undefined} value={form.sellingPrice} onChange={setField} />{fieldErrors.sellingPrice && <small className="field-error" id="product-price-error">{fieldErrors.sellingPrice}</small>}</label>
    </div></section>
    <details className="admin-panel admin-advanced"><summary>Advanced product details <span>Optional descriptions, inventory, specifications and SEO</span></summary><div className="admin-form-grid">
      <label>SKU<input name="sku" maxLength="64" value={form.sku} placeholder="Auto-generated if blank" onChange={setField} /></label>
      <label>Product type<select name="productType" value={form.productType || ''} onChange={setField}><option value="">Not specified</option><option value="FRAME">Frame</option><option value="MIRROR">Mirror</option><option value="CLOCK">Clock</option><option value="DECOR">Home decor</option></select></label>
      <label>URL slug<input value={form.slug || (id ? '' : 'Generated from product name')} readOnly /></label>
      <label>List price (PKR, optional)<input name="listPrice" type="number" min="0" max="1000000000" step="0.01" aria-invalid={Boolean(fieldErrors.listPrice)} aria-describedby={fieldErrors.listPrice ? 'product-list-price-error' : undefined} value={form.listPrice} onChange={setField} />{fieldErrors.listPrice && <small className="field-error" id="product-list-price-error">{fieldErrors.listPrice}</small>}</label>
      <label>Stock quantity<input name="stock" type="number" min="0" max="100000" step="1" aria-invalid={Boolean(fieldErrors.stock)} aria-describedby={fieldErrors.stock ? 'product-stock-error' : undefined} value={form.stock} onChange={setField} />{fieldErrors.stock && <small className="field-error" id="product-stock-error">{fieldErrors.stock}</small>}</label>
      <label>Low-stock alert at<input name="lowStockThreshold" type="number" min="0" max="100000" step="1" aria-invalid={Boolean(fieldErrors.lowStockThreshold)} aria-describedby={fieldErrors.lowStockThreshold ? 'product-low-stock-error' : undefined} value={form.lowStockThreshold} onChange={setField} />{fieldErrors.lowStockThreshold && <small className="field-error" id="product-low-stock-error">{fieldErrors.lowStockThreshold}</small>}</label>
      {[
        ['material', 'Material'], ['color', 'Colour / finish'], ['size', 'Size / dimensions'],
        ['shape', 'Shape'], ['width', 'Width'], ['height', 'Height'], ['depth', 'Depth'],
        ['photoSize', 'Photo size'], ['frameWidth', 'Frame width'], ['orientation', 'Orientation'],
        ['diameter', 'Diameter'], ['mountingInfo', 'Mounting information'],
      ].map(([name, label]) => <label key={name}>{label}<input name={name} value={form[name] || ''} onChange={setField} /></label>)}
      <label>Short description<textarea name="shortDescription" maxLength="400" value={form.shortDescription || ''} onChange={setField} /></label>
      <label>Full description<textarea name="fullDescription" rows="4" maxLength="12000" value={form.fullDescription || ''} onChange={setField} /></label>
      <label>Search keywords<input name="keywordsText" value={form.keywordsText || ''} placeholder="calligraphy, Islamic art, gifting" onChange={setField} /><small className="muted-copy">Separate terms with commas to help customers find this product.</small></label>
      <label>Care instructions<textarea name="careInstructions" rows="3" maxLength="2000" value={form.careInstructions || ''} onChange={setField} /></label>
      <label>SEO title<input name="seoTitle" maxLength="255" value={form.seoTitle || ''} placeholder="Generated from product name if blank" onChange={setField} /></label>
      <label>SEO description<textarea name="seoDescription" maxLength="1000" value={form.seoDescription || ''} placeholder="Generated from product details if blank" onChange={setField} /></label>
    </div><div className="check-row">{[['isActive', 'Published'], ['isFeatured', 'Featured'], ['isBestSeller', 'Best seller'], ['isNewArrival', 'New arrival']].map(([key, label]) => <label key={key}><input type="checkbox" name={key} checked={Boolean(form[key])} onChange={setField} /> {label}</label>)}</div></details>
    <section className="admin-panel"><h2>Product images</h2><p className="muted-copy">Images are optional. JPEG, PNG or WebP · up to 8 images per upload · 8 MB each. Existing images are kept unless removed here.</p><input key={fileInputKey} type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => { const selected = [...event.target.files]; if (selected.length > 8) { event.target.value = ''; setFiles([]); setError('Choose up to 8 product images.'); return; } setFiles(selected); setError(''); setSuccess(''); }} />{previews.length > 0 && <div className="admin-image-grid">{previews.map(({ file, url }) => <div key={`${file.name}-${file.lastModified}`}><img src={url} alt={`Preview of ${file.name}`} /><small>{file.name}</small><button type="button" className="text-button danger-text" onClick={() => setFiles((current) => current.filter((item) => item !== file))}>Remove selected</button></div>)}</div>}{form.images?.length > 0 && <div className="admin-image-grid">{form.images.map((image) => <div key={image._id}><img src={image.url} alt={image.altText || form.name} /><button type="button" className="text-button danger-text" onClick={() => deleteImage(image)}>Remove image</button>{image.isPrimary && <small>Primary image</small>}</div>)}</div>}</section>
    <div className="admin-form-actions"><button className="button button-dark" disabled={busy}>{busy ? 'Saving…' : 'Save product'}</button><Link className="button button-outline" to="/admin/products">Cancel</Link></div>
  </form></>;
}

function AdminCategories() {
  const [categories, setCategories] = useState([]);
  const [error, setError] = useState('');
  const load = () => api('/admin/categories').then(({ categories: rows }) => setCategories(rows)).catch((reason) => setError(reason.message));
  useEffect(load, []);
  const remove = async (category) => {
    if (!window.confirm(`Delete category “${category.name}”?`)) return;
    try { await api(`/admin/categories/${category._id}`, { method: 'DELETE' }); load(); } catch (reason) { setError(reason.message); }
  };
  return <><PageTitle kicker="Catalogue structure" title="Categories" copy="Organize the collection and choose the categories shown on the homepage."><Link className="button button-dark" to="/admin/categories/new">Add category</Link></PageTitle><Notice>{error}</Notice><div className="admin-table-wrap"><table><thead><tr><th>Name</th><th>Slug</th><th>Homepage</th><th>Visible</th><th>Actions</th></tr></thead><tbody>{categories.map((category) => <tr key={category._id}><td>{category.name}</td><td>{category.slug}</td><td>{category.isFeatured ? 'Yes' : 'No'}</td><td>{category.isActive ? 'Yes' : 'No'}</td><td><Link to={`/admin/categories/${category._id}`}>Edit</Link> · <button className="text-button danger-text" onClick={() => remove(category)}>Delete</button></td></tr>)}</tbody></table>{!categories.length && <p className="empty-inline">No categories have been created.</p>}</div></>;
}

function CategoryForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', slug: '', description: '', image: '', isFeatured: false, isActive: true, ordering: 0, seoTitle: '', seoDescription: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (id) api('/admin/categories').then(({ categories }) => {
      const category = categories.find((item) => item._id === id);
      if (!category) throw new Error('Category not found.');
      setForm(category);
    }).catch((reason) => setError(reason.message));
  }, [id]);
  const setField = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const applyCategoryPreset = (event) => {
    const preset = CATEGORY_PRESETS.find((item) => item.slug === event.target.value);
    if (preset) setForm((current) => ({ ...current, ...preset }));
  };
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      await api(id ? `/admin/categories/${id}` : '/admin/categories', { method: id ? 'PUT' : 'POST', body: JSON.stringify(form) });
      navigate('/admin/categories');
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  };
  return <><PageTitle kicker="Catalogue structure" title={id ? 'Edit category' : 'Create category'} /><form className="admin-form admin-form-narrow admin-panel" onSubmit={submit}><Notice>{error}</Notice>{!id && <label>Suggested category<select defaultValue="" onChange={applyCategoryPreset}><option value="">Choose a category preset</option>{CATEGORY_PRESETS.map((preset) => <option value={preset.slug} key={preset.slug}>{preset.name}</option>)}</select></label>}<label>Category name<input required name="name" value={form.name} onChange={setField} /></label><label>Slug<input name="slug" value={form.slug || ''} onChange={setField} placeholder="Generated from name if blank" /></label><label>Description<textarea name="description" rows="4" value={form.description || ''} onChange={setField} /></label><label>Category image URL<input name="image" value={form.image || ''} onChange={setField} placeholder="/media/categories/example.jpg" /></label><label>Display order<input name="ordering" type="number" min="0" value={form.ordering || 0} onChange={setField} /></label><label>SEO title<input name="seoTitle" value={form.seoTitle || ''} onChange={setField} /></label><label>SEO description<input name="seoDescription" value={form.seoDescription || ''} onChange={setField} /></label><p className="empty-inline">Public category links appear only when the category has active products.</p><div className="check-row"><label><input type="checkbox" name="isFeatured" checked={Boolean(form.isFeatured)} onChange={setField} /> Show on homepage</label><label><input type="checkbox" name="isActive" checked={Boolean(form.isActive)} onChange={setField} /> Visible in shop</label></div><div className="admin-form-actions"><button className="button button-dark" disabled={busy}>{busy ? 'Saving…' : 'Save category'}</button><Link className="button button-outline" to="/admin/categories">Cancel</Link></div></form></>;
}

function AdminOrders() {
  const [orders, setOrders] = useState([]);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const load = () => api(`/admin/orders${status ? `?status=${status}` : ''}`).then(({ orders: rows }) => { setOrders(rows); setError(''); }).catch((reason) => setError(reason.message));
  useEffect(load, [status]);
  const update = async (order, nextStatus = order.status) => {
    setBusyId(order.id); setError('');
    try {
      const { order: changed } = await api(`/admin/orders/${order.id}`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus, adminNotes: order.adminNotes || '' }) });
      setOrders((current) => current.map((item) => item.id === changed.id ? changed : item));
    } catch (reason) { setError(reason.message); }
    finally { setBusyId(''); }
  };
  return <><PageTitle kicker="Fulfillment" title="Customer orders" copy="Update order status and add private fulfillment notes." /><div className="admin-toolbar"><label>Filter by status<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All orders</option>{orderStatuses.map((value) => <option key={value}>{value}</option>)}</select></label></div><Notice>{error}</Notice><div className="order-admin-list">{orders.map((order) => <article className="admin-panel order-admin-card" key={order.id}><div className="order-admin-head"><div><p className="eyebrow">{order.orderNumber}</p><h2>{order.fullName}</h2><p>{order.phone} · {order.email} · {order.city}</p></div><strong>{money(order.grandTotal)}</strong></div><div className="order-admin-items">{order.items.map((item, index) => <span key={`${item.sku}-${index}`}>{item.quantity} × {item.productName} · {money(item.lineTotal)}</span>)}</div><div className="order-admin-controls"><label>Order status<select value={order.status} disabled={busyId === order.id} onChange={(event) => update(order, event.target.value)}>{orderStatuses.map((value) => <option key={value}>{value}</option>)}</select></label><p>{order.addressLine}{order.area && `, ${order.area}`}</p></div>{order.deliveryNotes && <p className="muted-copy">Delivery notes: {order.deliveryNotes}</p>}<label>Private staff notes<textarea rows="2" maxLength="5000" value={order.adminNotes || ''} onChange={(event) => setOrders((current) => current.map((item) => item.id === order.id ? { ...item, adminNotes: event.target.value } : item))} /></label><button className="text-button" disabled={busyId === order.id} onClick={() => update(order)}>Save staff notes</button><small>Placed {new Date(order.createdAt).toLocaleString()} · {order.estimatedDeliveryDays}</small></article>)}{!orders.length && <div className="empty-state"><h2>No matching orders</h2></div>}</div></>;
}

function AdminCustomers() {
  const [customers, setCustomers] = useState([]);
  const [error, setError] = useState('');
  const load = () => api('/admin/customers').then(({ customers: rows }) => setCustomers(rows)).catch((reason) => setError(reason.message));
  useEffect(load, []);
  const toggle = async (customer) => {
    try { const result = await api(`/admin/customers/${customer._id}`, { method: 'PATCH', body: JSON.stringify({ isActive: !customer.isActive }) }); setCustomers((current) => current.map((item) => item._id === customer._id ? { ...item, isActive: result.isActive } : item)); }
    catch (reason) { setError(reason.message); }
  };
  return <><PageTitle kicker="Customer directory" title="Customers" copy="View customer order history totals and enable or disable sign-in access." /><Notice>{error}</Notice><div className="admin-table-wrap"><table><thead><tr><th>Customer</th><th>Phone</th><th>City</th><th>Orders</th><th>Lifetime spend</th><th>Account</th><th /></tr></thead><tbody>{customers.map((customer) => <tr key={customer._id}><td><strong>{customer.firstName} {customer.lastName}</strong><br /><small>{customer.email}</small></td><td>{customer.phone || '—'}</td><td>{customer.city || '—'}</td><td>{customer.orders}</td><td>{money(customer.spent)}</td><td>{customer.isActive ? 'Active' : 'Disabled'}</td><td><button className="text-button" onClick={() => toggle(customer)}>{customer.isActive ? 'Disable' : 'Enable'}</button></td></tr>)}</tbody></table>{!customers.length && <p className="empty-inline">No customer accounts yet.</p>}</div></>;
}

function AdminInventory() {
  const [products, setProducts] = useState([]);
  const [error, setError] = useState('');
  const load = () => api('/admin/inventory').then(({ products: rows }) => setProducts(rows)).catch((reason) => setError(reason.message));
  useEffect(load, []);
  const changeStock = async (product, value) => {
    try { const { product: changed } = await api(`/admin/inventory/${product.id}`, { method: 'PATCH', body: JSON.stringify({ stock: Number(value) }) }); setProducts((current) => current.map((row) => row.id === changed.id ? changed : row)); }
    catch (reason) { setError(reason.message); }
  };
  return <><PageTitle kicker="Workshop stock" title="Inventory" copy="Stock is checked at checkout and reserved atomically to prevent overselling." /><Notice>{error}</Notice><div className="admin-table-wrap"><table><thead><tr><th>SKU</th><th>Product</th><th>Category</th><th>Stock quantity</th><th>Low-stock at</th><th>State</th></tr></thead><tbody>{products.map((product) => <tr key={product.id}><td>{product.sku}</td><td>{product.name}</td><td>{product.category?.name}</td><td><input aria-label={`Stock for ${product.name}`} className="stock-input" type="number" min="0" value={product.stock} onChange={(event) => setProducts((current) => current.map((row) => row.id === product.id ? { ...row, stock: event.target.value } : row))} onBlur={(event) => changeStock(product, event.target.value)} /></td><td>{product.lowStockThreshold}</td><td>{Number(product.stock) <= product.lowStockThreshold ? 'Low stock' : 'In stock'}</td></tr>)}</tbody></table></div></>;
}

function AdminSettings() {
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/admin/settings').then(({ settings: data }) => setSettings(data)).catch((reason) => setError(reason.message)); }, []);
  if (!settings) return <p className="loading-state">Loading store settings…</p>;
  const setField = (event) => setSettings((current) => ({ ...current, [event.target.name]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const result = await api('/admin/settings', { method: 'PUT', body: JSON.stringify(settings) });
      setSettings(result.settings); setMessage('Store settings saved.');
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  };
  return <><PageTitle kicker="Store operations" title="Store settings" copy="Manage business information, shipping, announcement and homepage content." /><form className="admin-form" onSubmit={submit}><Notice>{error}</Notice><Notice tone="success">{message}</Notice>
    <section className="admin-panel"><h2>Business information</h2><div className="admin-form-grid">{[['storeName', 'Store name'], ['tagline', 'Tagline'], ['phone', 'Phone'], ['whatsapp', 'WhatsApp number'], ['email', 'Business email'], ['businessHours', 'Business hours'], ['instagram', 'Instagram URL'], ['facebook', 'Facebook URL']].map(([name, label]) => <label key={name}>{label}<input name={name} value={settings[name] || ''} onChange={setField} /></label>)}</div><label>Address<textarea name="address" rows="3" value={settings.address || ''} onChange={setField} /></label></section>
    <section className="admin-panel"><h2>Shipping policies</h2><div className="admin-form-grid"><label>Standard delivery fee (PKR)<input type="number" min="0" name="deliveryFee" value={settings.deliveryFee} onChange={setField} /></label><label>Free delivery threshold (PKR)<input type="number" min="0" name="freeDeliveryThreshold" value={settings.freeDeliveryThreshold} onChange={setField} /></label><label>Estimated delivery days<input name="estimatedDeliveryDays" value={settings.estimatedDeliveryDays || ''} onChange={setField} /></label></div><label className="check-label"><input type="checkbox" name="isShippingEnabled" checked={Boolean(settings.isShippingEnabled)} onChange={setField} /> Accept deliveries</label><h3>City rates</h3>{(settings.cityRates || []).map((rate, index) => <div className="city-rate-row" key={`${rate.city}-${index}`}><input aria-label="City" value={rate.city} onChange={(event) => setSettings((current) => ({ ...current, cityRates: current.cityRates.map((item, i) => i === index ? { ...item, city: event.target.value } : item) }))} /><input aria-label="Delivery fee" type="number" min="0" value={rate.fee} onChange={(event) => setSettings((current) => ({ ...current, cityRates: current.cityRates.map((item, i) => i === index ? { ...item, fee: Number(event.target.value) } : item) }))} /><input aria-label="Estimated delivery" value={rate.estimatedDays || ''} onChange={(event) => setSettings((current) => ({ ...current, cityRates: current.cityRates.map((item, i) => i === index ? { ...item, estimatedDays: event.target.value } : item) }))} /><label><input type="checkbox" checked={Boolean(rate.isActive)} onChange={(event) => setSettings((current) => ({ ...current, cityRates: current.cityRates.map((item, i) => i === index ? { ...item, isActive: event.target.checked } : item) }))} /> Active</label><button type="button" className="text-button danger-text" onClick={() => setSettings((current) => ({ ...current, cityRates: current.cityRates.filter((_, i) => i !== index) }))}>Remove</button></div>)}<button type="button" className="button button-outline" onClick={() => setSettings((current) => ({ ...current, cityRates: [...(current.cityRates || []), { city: '', fee: 0, estimatedDays: '', isActive: true }] }))}>Add city rate</button></section>
    <section className="admin-panel"><h2>Announcement & homepage</h2><label>Announcement text<input name="announcementText" value={settings.announcementText || ''} onChange={setField} /></label><label className="check-label"><input type="checkbox" name="isAnnouncementActive" checked={Boolean(settings.isAnnouncementActive)} onChange={setField} /> Show announcement bar</label><label>Hero heading<input name="heroHeading" value={settings.heroHeading || ''} onChange={setField} /></label><label>Hero copy<textarea name="heroSubheading" rows="3" value={settings.heroSubheading || ''} onChange={setField} /></label><div className="admin-form-grid"><label>First button text<input name="heroButtonText1" value={settings.heroButtonText1 || ''} onChange={setField} /></label><label>First button link<input name="heroButtonLink1" value={settings.heroButtonLink1 || ''} onChange={setField} /></label><label>Second button text<input name="heroButtonText2" value={settings.heroButtonText2 || ''} onChange={setField} /></label><label>Second button link<input name="heroButtonLink2" value={settings.heroButtonLink2 || ''} onChange={setField} /></label><label>Hero image URL<input name="heroImage" value={settings.heroImage || ''} onChange={setField} /></label></div></section>
    <button className="button button-dark" disabled={busy}>{busy ? 'Saving…' : 'Save store settings'}</button>
  </form></>;
}

function RequireAdmin() {
  const { user, authChecked } = useAuth();
  if (!authChecked) return <p className="loading-state">Checking administrator access…</p>;
  if (!user || user.role !== 'admin') return <Navigate to="/admin/login" replace />;
  return <AdminLayout><Routes>
    <Route index element={<AdminHome />} />
    <Route path="products" element={<AdminProducts />} />
    <Route path="products/new" element={<ProductForm />} />
    <Route path="products/:id" element={<ProductForm />} />
    <Route path="categories" element={<AdminCategories />} />
    <Route path="categories/new" element={<CategoryForm />} />
    <Route path="categories/:id" element={<CategoryForm />} />
    <Route path="orders" element={<AdminOrders />} />
    <Route path="inventory" element={<AdminInventory />} />
    <Route path="customers" element={<AdminCustomers />} />
    <Route path="settings" element={<AdminSettings />} />
    <Route path="*" element={<Navigate to="/admin" replace />} />
  </Routes></AdminLayout>;
}

export default function Admin() {
  const { user, authChecked } = useAuth();
  return <Routes>
    <Route path="login" element={authChecked && user?.role === 'admin' ? <Navigate to="/admin" replace /> : <AdminLogin />} />
    <Route path="*" element={<RequireAdmin />} />
  </Routes>;
}
