import { useEffect, useState } from "react";
import { api, getToken, setToken } from "./api.js";
import { cartCount, onCartChange, readCart } from "./cart.js";
import Account from "./components/Account.jsx";
import Admin from "./components/Admin.jsx";
import Cart from "./components/Cart.jsx";
import Checkout, { OrderConfirmation } from "./components/Checkout.jsx";
import MyOrders from "./components/Orders.jsx";
import ProductDetail from "./components/ProductDetail.jsx";
import Storefront from "./components/Storefront.jsx";

// Hash routes keep deep links working on any static host:
// #/ shop, #/product/<slug> detail, #/cart, #/checkout, #/orders,
// #/order/<id> tracking, #/admin dashboard, #/account sign in.
function parseRoute() {
  const hash = window.location.hash.replace(/^#/, "") || "/";
  const product = hash.match(/^\/product\/([^/]+)$/);
  if (product) return { name: "product", slug: decodeURIComponent(product[1]) };
  const order = hash.match(/^\/order\/([^/]+)$/);
  if (order) return { name: "order", id: decodeURIComponent(order[1]) };
  if (hash === "/cart") return { name: "cart" };
  if (hash === "/checkout") return { name: "checkout" };
  if (hash === "/orders") return { name: "orders" };
  if (hash === "/admin") return { name: "admin" };
  if (hash === "/account") return { name: "account" };
  return { name: "shop" };
}

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(Boolean(getToken()));
  const [route, setRoute] = useState(parseRoute);
  const [inCart, setInCart] = useState(() => cartCount());

  useEffect(() => {
    const onHashChange = () => setRoute(parseRoute());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(
    () => onCartChange(() => setInCart(cartCount(readCart()))),
    []
  );

  // Restore the session on refresh instead of asking for login again.
  useEffect(() => {
    if (!getToken()) return;
    api("/api/auth/me")
      .then((data) => setUser(data.user))
      .catch(() => setToken(null))
      .finally(() => setChecking(false));
  }, []);

  function signOut() {
    setToken(null);
    setUser(null);
  }

  return (
    <div className="page">
      <header className="topbar">
        <a className="logo" href="#/">
          Shopora
        </a>
        <nav className="topnav" aria-label="Main">
          <a href="#/" aria-current={route.name === "shop" ? "page" : undefined}>
            Shop
          </a>
          <a
            href="#/cart"
            aria-current={route.name === "cart" ? "page" : undefined}
          >
            Cart{inCart > 0 && <span className="cart-count">{inCart}</span>}
          </a>
          {user && (
            <a
              href="#/orders"
              aria-current={route.name === "orders" ? "page" : undefined}
            >
              Orders
            </a>
          )}
          {user?.role === "admin" && (
            <a
              href="#/admin"
              aria-current={route.name === "admin" ? "page" : undefined}
            >
              Admin
            </a>
          )}
          <a
            href="#/account"
            aria-current={route.name === "account" ? "page" : undefined}
          >
            {user ? "Account" : "Sign in"}
          </a>
          {user && (
            <span className="account-name">
              {user.name.split(" ")[0]}
              <span className={`badge badge-${user.role}`}>{user.role}</span>
            </span>
          )}
        </nav>
      </header>

      <main className="main">
        {route.name === "product" ? (
          <ProductDetail slug={route.slug} />
        ) : route.name === "cart" ? (
          <Cart />
        ) : route.name === "checkout" ? (
          <Checkout user={user} />
        ) : route.name === "orders" ? (
          <MyOrders user={user} />
        ) : route.name === "admin" ? (
          <Admin user={user} checking={checking} />
        ) : route.name === "order" ? (
          <OrderConfirmation id={route.id} />
        ) : route.name === "account" ? (
          <Account
            user={user}
            checking={checking}
            onSignedIn={setUser}
            onSignOut={signOut}
          />
        ) : (
          <Storefront />
        )}
      </main>

      <footer className="footer">
        <span>Shopora — fragrance, watches, bags, and apparel.</span>
        <span className="muted">
          Built with React, Node.js, Express, MongoDB, and Stripe.
        </span>
      </footer>
    </div>
  );
}
