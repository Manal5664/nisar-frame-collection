import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from './api.js';
import Admin from './Admin.jsx';
import { AuthContext, CartContext } from './contexts.jsx';
import {
  AccountOrders,
  AccountProfile,
  CartPage,
  CheckoutPage,
  ContactPage,
  HomePage,
  LoginPage,
  OrderPage,
  ProductDetailPage,
  RegisterPage,
  ResetPasswordPage,
  ShopPage,
  TrackOrderPage,
} from './Pages.jsx';

function Header({ settings, categories, user, cartCount }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const navigate = useNavigate();
  const submitSearch = (event) => {
    event.preventDefault();
    navigate(`/shop?q=${encodeURIComponent(searchText.trim())}`);
    setMenuOpen(false);
  };
  const name = settings?.storeName || "Nisar's Frame Collection";
  const whatsapp = String(settings?.whatsapp || '').replace(/\D/g, '');

  return (
    <>
      {settings?.isAnnouncementActive !== false && <div className="announcement">
        <span>{settings?.announcementText || 'Premium Frames & Mirrors — Delivered Across Pakistan'}</span>
        {settings?.phone && <a href={`tel:${settings.phone.replace(/[^\d+]/g, '')}`}>{settings.phone}</a>}
        {whatsapp && <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer">WhatsApp</a>}
      </div>}
      <header className="site-header">
        <button type="button" className="menu-toggle" onClick={() => setMenuOpen(!menuOpen)} aria-label="Toggle navigation">{menuOpen ? '×' : '☰'}</button>
        <Link className="brand" to="/">{settings?.logo ? <img src={settings.logo} alt={name} /> : name}</Link>
        <nav className={menuOpen ? 'main-nav is-open' : 'main-nav'} aria-label="Main navigation">
          <NavLink to="/" onClick={() => setMenuOpen(false)}>Home</NavLink>
          <NavLink to="/shop" onClick={() => setMenuOpen(false)}>Shop all</NavLink>
          <NavLink to="/frames" onClick={() => setMenuOpen(false)}>Frames</NavLink>
          <NavLink to="/mirrors" onClick={() => setMenuOpen(false)}>Mirrors</NavLink>
          <NavLink to="/clocks" onClick={() => setMenuOpen(false)}>Clocks</NavLink>
          <NavLink to="/contact" onClick={() => setMenuOpen(false)}>Contact</NavLink>
          <details className="category-nav">
            <summary>Categories</summary>
            <ul className="category-nav-menu">
              {categories.map((category) => <li key={category._id || category.id}><NavLink to={`/category/${category.slug}`} onClick={() => setMenuOpen(false)}>{category.name}</NavLink></li>)}
            </ul>
          </details>
          <NavLink to="/track-order" onClick={() => setMenuOpen(false)}>Track order</NavLink>
        </nav>
        <form className="header-search" onSubmit={submitSearch}>
          <label className="sr-only" htmlFor="header-search">Search products</label>
          <input id="header-search" value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Search the collection" />
          <button type="submit" aria-label="Search">⌕</button>
        </form>
        <div className="header-actions">
          <Link to={user ? '/account/profile' : '/account/login'} aria-label={user ? 'Your account' : 'Sign in'}>{user ? user.firstName || 'Account' : 'Sign in'}</Link>
          <Link className="cart-link" to="/cart">Bag <span>{cartCount}</span></Link>
        </div>
      </header>
    </>
  );
}

function Footer({ settings }) {
  const whatsapp = String(settings?.whatsapp || '').replace(/\D/g, '');
  return <footer className="site-footer">
    <div className="footer-inner">
      <div><Link className="footer-brand" to="/">{settings?.storeName || "Nisar's Frame Collection"}</Link><p>{settings?.tagline || 'Frame Your Moments. Reflect Your Style.'}</p></div>
      <div><h2>Visit or contact</h2><p>{settings?.address || 'Karachi, Pakistan'}</p>{settings?.phone && <a href={`tel:${settings.phone.replace(/[^\d+]/g, '')}`}>{settings.phone}</a>}{settings?.email && <a href={`mailto:${settings.email}`}>{settings.email}</a>}</div>
      <div><h2>Explore</h2><Link to="/shop">Shop all</Link><Link to="/contact">Custom framing enquiries</Link><Link to="/track-order">Track an order</Link><Link to="/account/orders">Order history</Link><Link to="/account/profile">Customer profile</Link><Link to="/admin/login">Staff sign in</Link></div>
      {whatsapp && <a className="whatsapp-link" href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer">Chat on WhatsApp ↗</a>}
    </div>
    <div className="footer-bottom">© {new Date().getFullYear()} {settings?.storeName || "Nisar's Frame Collection"} · Cash on Delivery available across Pakistan</div>
  </footer>;
}

function App({ initialData = null }) {
  const [cart, setCart] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('nfc-cart') || '[]');
      return Array.isArray(saved) ? saved.filter((item) => typeof item.id === 'string' && Number.isInteger(item.quantity) && item.quantity > 0) : [];
    } catch { return []; }
  });
  const [user, setUser] = useState(null);
  const [settings, setSettings] = useState(initialData?.settings || null);
  const [categories, setCategories] = useState(initialData?.categories || []);
  const [authChecked, setAuthChecked] = useState(false);
  const [notice, setNotice] = useState('');
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    localStorage.setItem('nfc-cart', JSON.stringify(cart));
  }, [cart]);

  useEffect(() => {
    api('/settings/public')
      .then(({ settings: data, categories: categoryData, searchIndexingEnabled }) => {
        setSettings({ ...data, searchIndexingEnabled });
        setCategories(categoryData);
      })
      .catch((error) => setNotice(error.message));
    api('/auth/me').then(({ user: current }) => setUser(current)).catch(() => {}).finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    let robots = document.querySelector('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement('meta');
      robots.name = 'robots';
      document.head.appendChild(robots);
    }
    const privateRoute = /^\/(?:account|admin|cart|checkout|order|track-order)(?:\/|$)/.test(location.pathname);
    const filteredRoute = location.pathname === '/search'
      || (['/shop', '/clocks'].includes(location.pathname) && Boolean(location.search));
    const dataRoute = /^\/(?:category|product)\/[^/]+$/.test(location.pathname);
    if (dataRoute) return;
    const knownPublicRoute = ['/', '/shop', '/frames', '/mirrors', '/clocks', '/contact'].includes(location.pathname);
    robots.content = settings?.searchIndexingEnabled && knownPublicRoute && !privateRoute && !filteredRoute
      ? 'index, follow'
      : 'noindex, nofollow';
    if (!settings?.searchIndexingEnabled || privateRoute || filteredRoute || !knownPublicRoute) {
      document.querySelector('link[rel="canonical"]')?.remove();
    }
  }, [settings?.searchIndexingEnabled, location.pathname, location.search]);

  useEffect(() => {
    const titles = {
      '/cart': "Shopping Bag — Nisar's Frame Collection",
      '/checkout': "Checkout — Nisar's Frame Collection",
      '/track-order': "Track Your Order — Nisar's Frame Collection",
      '/account/login': "Sign In — Nisar's Frame Collection",
      '/account/register': "Create an Account — Nisar's Frame Collection",
      '/account/reset': "Reset Password — Nisar's Frame Collection",
      '/account/orders': "Your Orders — Nisar's Frame Collection",
      '/account/profile': "Profile & Address — Nisar's Frame Collection",
      '/admin': "Store Administration — Nisar's Frame Collection",
      '/admin/login': "Administrator Sign In — Nisar's Frame Collection",
    };
    if (titles[location.pathname]) document.title = titles[location.pathname];
    else if (location.pathname.startsWith('/admin/')) document.title = `Store Administration — Nisar's Frame Collection`;
    else if (/^\/order\/[^/]+$/.test(location.pathname)) document.title = `Order Details — Nisar's Frame Collection`;
    else if (!['/', '/shop', '/frames', '/mirrors', '/clocks', '/contact', '/search'].includes(location.pathname)
      && !/^\/(?:category|product|order)\/[^/]+$/.test(location.pathname)) {
      document.title = "Page Not Found — Nisar's Frame Collection";
    }
  }, [location.pathname]);

  const addToCart = useCallback((product, quantity = 1) => {
    if (product.stock <= 0) {
      setNotice('This product is currently out of stock.');
      return;
    }
    const id = String(product.id || product._id);
    setCart((current) => {
      const existing = current.find((line) => line.id === id);
      const nextQuantity = Math.min(product.stock, (existing?.quantity || 0) + quantity);
      return existing
        ? current.map((line) => line.id === id ? { ...line, quantity: nextQuantity } : line)
        : [...current, { id, quantity: Math.min(product.stock, quantity) }];
    });
    setNotice(`${product.name} added to your bag.`);
    window.setTimeout(() => setNotice(''), 2600);
  }, []);

  const updateQuantity = useCallback((id, quantity, maxStock) => {
    if (quantity <= 0) return setCart((current) => current.filter((line) => line.id !== id));
    setCart((current) => current.map((line) => line.id === id ? { ...line, quantity: Math.min(maxStock, quantity) } : line));
  }, []);

  const removeFromCart = useCallback((id) => setCart((current) => current.filter((line) => line.id !== id)), []);
  const clearCart = useCallback(() => setCart([]), []);
  const signOut = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' });
    setUser(null);
    navigate('/');
  }, [navigate]);
  const cartValue = useMemo(() => ({
    cart, addToCart, updateQuantity, removeFromCart, clearCart,
    count: cart.reduce((total, item) => total + item.quantity, 0),
  }), [cart, addToCart, updateQuantity, removeFromCart, clearCart]);

  return (
    <AuthContext.Provider value={{ user, setUser, authChecked, signOut }}>
      <CartContext.Provider value={cartValue}>
        <div className="app-shell">
          <Header settings={settings} categories={categories} user={user} cartCount={cartValue.count} />
          {notice && <div className="global-notice" role="status">{notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss">×</button></div>}
          <main>
            <Routes>
              <Route path="/" element={<HomePage settings={settings} categories={categories} initialData={initialData?.home} />} />
              <Route path="/shop" element={<ShopPage indexingEnabled={settings?.searchIndexingEnabled} />} />
              <Route path="/search" element={<ShopPage indexingEnabled={settings?.searchIndexingEnabled} />} />
              <Route path="/frames" element={<ShopPage type="FRAME" title="Frames" indexingEnabled={settings?.searchIndexingEnabled} />} />
              <Route path="/mirrors" element={<ShopPage type="MIRROR" title="Mirrors" indexingEnabled={settings?.searchIndexingEnabled} />} />
              <Route path="/clocks" element={<ShopPage type="CLOCK" title="Clocks" indexingEnabled={settings?.searchIndexingEnabled} />} />
              <Route path="/contact" element={<ContactPage settings={settings} />} />
              <Route path="/category/:slug" element={<ShopPage indexingEnabled={settings?.searchIndexingEnabled} />} />
              <Route path="/product/:slug" element={<ProductDetailPage settings={settings} />} />
              <Route path="/cart" element={<CartPage settings={settings} />} />
              <Route path="/checkout" element={<CheckoutPage settings={settings} />} />
              <Route path="/order/:orderNumber" element={<OrderPage />} />
              <Route path="/track-order" element={<TrackOrderPage />} />
              <Route path="/account/login" element={<LoginPage />} />
              <Route path="/account/register" element={<RegisterPage />} />
              <Route path="/account/reset" element={<ResetPasswordPage />} />
              <Route path="/account/orders" element={<AccountOrders />} />
              <Route path="/account/profile" element={<AccountProfile />} />
              <Route path="/admin/*" element={<Admin />} />
              <Route path="*" element={<div className="not-found"><h1>Page not found</h1><Link className="button button-dark" to="/shop">Explore the collection</Link></div>} />
            </Routes>
          </main>
          <Footer settings={settings} />
        </div>
      </CartContext.Provider>
    </AuthContext.Provider>
  );
}

export default App;
