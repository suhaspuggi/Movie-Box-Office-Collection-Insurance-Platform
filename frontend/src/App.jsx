import { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  BrowserRouter,
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import {
  boxOfficeConfig,
  deductibleConfig,
  formatINR,
  getProductionPlan,
  productionExtraExpenseTerms,
  productionPotentialExclusions,
  productionPlans,
  requiredAcknowledgements,
  termsVersion,
} from "./coverageData.js";
import {
  boxOfficeApplicationStatusLabel,
  getLatestBoxOfficeReviewerDecision,
  getCustomerFacingBoxOfficeStatus,
  hasOutstandingBoxOfficeClarification,
} from "./boxOfficeApplicationStatus.js";
import {
  getPostLoginDestination,
  getQuoteNavigationTarget,
} from "./quoteNavigation.js";
import { createCommercialRiskInput } from "./riskAnalysisRequest.js";
import {
  formatReportedAmount,
  getRiskConclusionAndReviewerGuidance,
  getHistoricalMovieFinancialDisplay,
  getHistoricalMetricStatus,
  getHistoricalMetricScoringStatus,
  getHistoricalCurrencyDescription,
  getPreviousMoviePerformance,
  summarizeHistoricalPerformance,
} from "./riskAnalysisPresentation.js";

const navigation = ["Home", "Our Products", "How It Works", "About", "Contact"];
const AuthContext = createContext({ user: null, setUser: () => {} });
const baseTitle = "CineShield — Insurance for Every Story";
const policyDisclaimer =
  "CineShield is an academic prototype, not an actual or approved insurance product. Displayed terms, limits, deductibles and estimates are illustrative and pending insurer, actuarial, legal and regulatory approval. They are not an offer or binder; actual cover and claim outcomes would depend on approved policy wording and assessment.";

function QuoteNavigationLink({ to, onClick, ...props }) {
  const { user, authLoading } = useContext(AuthContext);
  return (
    <Link
      {...props}
      to={getQuoteNavigationTarget(user, to, authLoading)}
      onClick={onClick}
    />
  );
}

function BrandMark() {
  return (
    <svg
      aria-hidden="true"
      className="brand-mark"
      viewBox="0 0 48 56"
      fill="none"
    >
      <path
        d="M24 2 44 9v17c0 12-8.5 21.5-20 27C12.5 47.5 4 38 4 26V9L24 2Z"
        fill="#F4473A"
        stroke="#FFFFFF"
        strokeWidth="2"
      />
      <path
        d="M24 7 39 12v14c0 9-6 16.4-15 21-9-4.6-15-12-15-21V12L24 7Z"
        fill="#233849"
      />
      <circle cx="24" cy="27" r="11" stroke="#FFF8ED" strokeWidth="2" />
      <circle cx="24" cy="27" r="4" fill="#FFF8ED" />
      <circle cx="24" cy="18" r="2.4" fill="#FFF8ED" />
      <circle cx="32" cy="23" r="2.4" fill="#FFF8ED" />
      <circle cx="29" cy="33" r="2.4" fill="#FFF8ED" />
      <circle cx="19" cy="33" r="2.4" fill="#FFF8ED" />
      <circle cx="16" cy="23" r="2.4" fill="#FFF8ED" />
    </svg>
  );
}

function ProductChooser({ onClose }) {
  useEffect(() => {
    function dismissOnEscape(event) {
      if (event.key === "Escape") onClose();
    }

    window.addEventListener("keydown", dismissOnEscape);
    return () => window.removeEventListener("keydown", dismissOnEscape);
  }, [onClose]);

  return (
    <div
      className="chooser-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="product-chooser"
        role="dialog"
        aria-modal="true"
        aria-labelledby="chooser-title"
      >
        <button
          className="chooser-close"
          type="button"
          aria-label="Close product selector"
          onClick={onClose}
        >
          ×
        </button>
        <p className="section-eyebrow">CHOOSE YOUR COVERAGE</p>
        <h2 id="chooser-title">Explore CineShield products</h2>
        <p className="chooser-intro">
          Start with a production plan or explore the separate theatrical
          box-office protection concept.
        </p>
        <div className="chooser-options">
          <Link
            className="chooser-option"
            to="/coverage/production"
            onClick={onClose}
          >
            <span className="product-index">01 / PRODUCTION</span>
            <span className="chooser-option-title">CineShield Production</span>
            <span className="chooser-option-copy">
              Compare Basic, Plus and Max plans for eligible production
              equipment and interruption-related extra expenses.
            </span>
            <span className="text-link">Explore three plans <span>→</span></span>
          </Link>
          <Link
            className="chooser-option"
            to="/coverage/box-office"
            onClick={onClose}
          >
            <span className="product-index">02 / THEATRICAL RELEASE</span>
            <span className="chooser-option-title">CineShield Box Office</span>
            <span className="chooser-option-copy">
              Review a separate, hypothetical pre-release theatrical
              box-office protection concept.
            </span>
            <span className="text-link">Explore the concept <span>→</span></span>
          </Link>
        </div>
        <p className="chooser-disclaimer">
          Prototype only. Neither product option represents approved or
          available insurance.
        </p>
      </section>
    </div>
  );
}

function SiteHeader({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, setUser, authLoading } = useContext(AuthContext);

  async function signOut() {
    try {
      await apiRequest("auth/logout", { method: "POST" });
      setUser(null);
      setMenuOpen(false);
      navigate("/");
    } catch (error) {
      onNotice(`Could not sign out: ${error.message}`);
    }
  }

  function handleNavigation(label) {
    setMenuOpen(false);
    if (label === "Our Products") {
      onChooseProduct();
      return;
    }
    if (label !== "Home") {
      onNotice(
        `${label} information is not part of this prototype yet.`,
      );
    }
  }

  return (
    <header
      className={`topbar${location.pathname === "/" ? "" : " coverage-topbar"}`}
    >
      <Link
        className="brand"
        to="/"
        aria-label="CineShield home"
        onClick={() => setMenuOpen(false)}
      >
        <BrandMark />
        <span className="brand-copy">
          <span className="brand-name">
            Cine<span>Shield</span>
          </span>
          <span className="brand-tagline">INSURANCE FOR EVERY STORY</span>
        </span>
      </Link>

      <button
        className={`menu-toggle${menuOpen ? " is-open" : ""}`}
        type="button"
        aria-label={menuOpen ? "Close navigation" : "Open navigation"}
        aria-expanded={menuOpen}
        aria-controls="primary-navigation"
        onClick={() => setMenuOpen((open) => !open)}
      >
        <span />
        <span />
        <span />
      </button>

      <nav
        className={`primary-navigation${menuOpen ? " is-open" : ""}`}
        id="primary-navigation"
        aria-label="Main navigation"
      >
        {navigation.map((item) =>
          item === "Home" ? (
            <Link
              className={`nav-link${location.pathname === "/" ? " active" : ""}`}
              key={item}
              to="/"
              onClick={() => setMenuOpen(false)}
            >
              {item}
            </Link>
          ) : (
            <button
              className={`nav-link${item === "Our Products" ? " product-nav-link" : ""}`}
              key={item}
              type="button"
              onClick={() => handleNavigation(item)}
            >
              {item}
            </button>
          ),
        )}
        <div className="header-actions">
          {authLoading ? (
            <span className="nav-account-label">Checking account…</span>
          ) : user ? (
            <>
              <span className="nav-account-label" title={user.email}>{user.displayName || user.email}</span>
              {["reviewer", "underwriter", "admin"].includes(user.role) ? (
                <Link className="login-button" to="/reviewer/box-office" onClick={() => setMenuOpen(false)}>Reviewer Portal</Link>
              ) : (
                <Link className="login-button" to="/dashboard" onClick={() => setMenuOpen(false)}>Dashboard</Link>
              )}
              <button className="nav-signout-button" type="button" onClick={signOut}>Sign Out</button>
            </>
          ) : (
            <>
              <Link className="login-button" to="/login" onClick={() => setMenuOpen(false)}>Sign In</Link>
              <Link className="nav-register-link" to="/register" onClick={() => setMenuOpen(false)}>Create Account</Link>
            </>
          )}
          <QuoteNavigationLink
            className="quote-button"
            to={{ pathname: "/quote/production", search: "", hash: "" }}
            onClick={() => setMenuOpen(false)}
          >
            Get a Quote
          </QuoteNavigationLink>
        </div>
      </nav>
    </header>
  );
}

function AccountSignOutButton({ onNotice, setMenuOpen }) {
  const { setUser } = useContext(AuthContext);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    try {
      await apiRequest("auth/logout", { method: "POST" });
      setUser(null);
      setMenuOpen(false);
      navigate("/");
    } catch (error) {
      onNotice(`Could not sign out: ${error.message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button className="portal-signout-button" type="button" disabled={busy} onClick={signOut}>
      {busy ? "Signing out…" : "Sign Out"}
    </button>
  );
}

function PortalMenuToggle({ menuOpen, setMenuOpen, navigationId }) {
  return (
    <button
      className={`menu-toggle${menuOpen ? " is-open" : ""}`}
      type="button"
      aria-label={menuOpen ? "Close navigation" : "Open navigation"}
      aria-expanded={menuOpen}
      aria-controls={navigationId}
      onClick={() => setMenuOpen((open) => !open)}
    >
      <span />
      <span />
      <span />
    </button>
  );
}

function CustomerDashboardHeader({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const location = useLocation();
  const links = [
    ["/dashboard", "Dashboard", location.pathname === "/dashboard"],
    ["/dashboard/applications", "My Applications", location.pathname.startsWith("/dashboard/applications")],
    ["/dashboard/policies", "My Policies", location.pathname.startsWith("/dashboard/policies")],
    ["/dashboard/claims", "My Claims", location.pathname.startsWith("/dashboard/claims")],
  ];

  return (
    <header className="portal-topbar">
      <Link className="brand" to="/dashboard" aria-label="CineShield customer dashboard" onClick={() => setMenuOpen(false)}>
        <BrandMark />
        <span className="brand-copy">
          <span className="brand-name">Cine<span>Shield</span></span>
          <span className="brand-tagline">CUSTOMER PORTAL</span>
        </span>
      </Link>
      <PortalMenuToggle menuOpen={menuOpen} setMenuOpen={setMenuOpen} navigationId="customer-portal-navigation" />
      <nav className={`portal-header-navigation${menuOpen ? " is-open" : ""}`} id="customer-portal-navigation" aria-label="Customer dashboard">
        {links.map(([to, label, active]) => (
          <Link
            key={to}
            className={`portal-header-link${active ? " active" : ""}`}
            aria-current={active ? "page" : undefined}
            to={to}
            onClick={() => setMenuOpen(false)}
          >
            {label}
          </Link>
        ))}
        <button className="portal-header-link" type="button" onClick={() => { setMenuOpen(false); onChooseProduct(); }}>
          Browse Plans
        </button>
        <AccountSignOutButton onNotice={onNotice} setMenuOpen={setMenuOpen} />
      </nav>
    </header>
  );
}

function ReviewerPortalHeader({ onNotice, menuOpen, setMenuOpen }) {
  return (
    <header className="portal-topbar reviewer-topbar">
      <Link className="brand" to="/reviewer/box-office" aria-label="CineShield reviewer queue" onClick={() => setMenuOpen(false)}>
        <BrandMark />
        <span className="brand-copy">
          <span className="brand-name">Cine<span>Shield</span></span>
          <span className="brand-tagline">REVIEWER PORTAL</span>
        </span>
      </Link>
      <PortalMenuToggle menuOpen={menuOpen} setMenuOpen={setMenuOpen} navigationId="reviewer-portal-navigation" />
      <nav className={`portal-header-navigation${menuOpen ? " is-open" : ""}`} id="reviewer-portal-navigation" aria-label="Reviewer portal">
        <Link className="portal-header-link active" aria-current="page" to="/reviewer/box-office" onClick={() => setMenuOpen(false)}>
          Reviewer Queue
        </Link>
        <Link className="portal-header-link" to="/reviewer/box-office/claims" onClick={() => setMenuOpen(false)}>
          Claims
        </Link>
        <AccountSignOutButton onNotice={onNotice} setMenuOpen={setMenuOpen} />
      </nav>
    </header>
  );
}

function PageFrame({ children, onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const location = useLocation();
  const { user, authLoading } = useContext(AuthContext);
  const customerAccountPath =
    location.pathname.startsWith("/dashboard") ||
    location.pathname.startsWith("/quotes") ||
    location.pathname.startsWith("/box-office/applications");
  const reviewerArea =
    location.pathname.startsWith("/reviewer/box-office") ||
    location.pathname.startsWith("/underwriting/box-office");
  const customerProductPath =
    location.pathname.startsWith("/coverage/") ||
    location.pathname.startsWith("/quote/");
  const customerArea =
    customerAccountPath ||
    (customerProductPath && user?.role === "customer");
  const waitingForPublicRouteSession =
    customerProductPath && authLoading;

  return (
    <div className="coverage-shell">
      {customerArea && user?.role === "customer" && (
        <CustomerDashboardHeader
          onNotice={onNotice}
          onChooseProduct={onChooseProduct}
          menuOpen={menuOpen}
          setMenuOpen={setMenuOpen}
        />
      )}
      {reviewerArea && ["reviewer", "underwriter", "admin"].includes(user?.role) && (
        <ReviewerPortalHeader onNotice={onNotice} menuOpen={menuOpen} setMenuOpen={setMenuOpen} />
      )}
      {!customerArea && !reviewerArea && !waitingForPublicRouteSession && (
        <SiteHeader
          onNotice={onNotice}
          onChooseProduct={onChooseProduct}
          menuOpen={menuOpen}
          setMenuOpen={setMenuOpen}
        />
      )}
      {authLoading && (customerArea || reviewerArea) && (
        <p className="loading-message portal-route-loading" role="status">Restoring your CineShield session…</p>
      )}
      {waitingForPublicRouteSession && (
        <p className="loading-message portal-route-loading" role="status">Checking your CineShield session…</p>
      )}
      {children}
    </div>
  );
}

function Breadcrumbs({ items }) {
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      {items.map((item, index) => (
        <span className="breadcrumb-item" key={item.label}>
          {index > 0 && <span className="breadcrumb-divider">/</span>}
          {item.to ? (
            <Link to={item.to}>{item.label}</Link>
          ) : (
            <span aria-current="page">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

function CoverageDisclaimer() {
  return (
    <aside className="coverage-disclaimer" aria-label="Important coverage note">
      <span className="disclaimer-icon" aria-hidden="true">!</span>
      <p>{policyDisclaimer}</p>
    </aside>
  );
}

function ProductionPlanComparison() {
  return (
    <section className="plan-comparison" aria-labelledby="plan-comparison-title">
      <p className="section-eyebrow">CONFIGURED LIMIT COMPARISON</p>
      <h2 id="plan-comparison-title">Compare Production plans</h2>
      <p>
        Basic, Plus and Max share the same prototype coverage rules. Higher
        configured limits do not automatically broaden covered causes of loss.
      </p>
      <div className="comparison-table-wrap" role="region" aria-label="Production plan comparison" tabIndex="0">
        <table className="comparison-table">
          <caption className="visually-hidden">Configured Production plan limits, deductibles and review conditions</caption>
          <thead>
            <tr>
              <th scope="col">Plan detail</th>
              {productionPlans.map((plan) => (
                <th scope="col" key={plan.slug}>{plan.tier}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Intended production profile</th>
              {productionPlans.map((plan) => (
                <td key={plan.slug}>{plan.intendedProfile}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">Equipment coverage limit</th>
              {productionPlans.map((plan) => (
                <td key={plan.slug}>{formatINR(plan.equipmentLimitRupees)}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">Extra-expense limit</th>
              {productionPlans.map((plan) => (
                <td key={plan.slug}>{formatINR(plan.extraExpenseLimitRupees)}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">Equipment deductible</th>
              {productionPlans.map((plan) => (
                <td key={plan.slug}>{formatINR(deductibleConfig.equipmentRupees)}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">Extra-expense deductible</th>
              {productionPlans.map((plan) => (
                <td key={plan.slug}>{formatINR(deductibleConfig.extraExpenseRupees)}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">Eligibility and underwriting</th>
              {productionPlans.map((plan) => (
                <td key={plan.slug}>Declared values within limits; acceptance and risk review required.</td>
              ))}
            </tr>
            <tr>
              <th scope="row">Sublimits / waiting period</th>
              {productionPlans.map((plan) => (
                <td key={plan.slug}>
                  {productionExtraExpenseTerms.waitingPeriodDays === null
                    ? "Waiting period not configured; confirmation needed."
                    : `Waiting period: ${productionExtraExpenseTerms.waitingPeriodDays} days.`}{" "}
                  {productionExtraExpenseTerms.sublimits.length === 0
                    ? "Sublimits not configured; confirmation needed."
                    : `Sublimits: ${productionExtraExpenseTerms.sublimits.join(", ")}.`}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ProductionCoverageInfo() {
  return (
    <section className="coverage-explainer" aria-labelledby="coverage-explainer-title">
      <p className="section-eyebrow">HOW PRODUCTION COVERAGE WORKS</p>
      <h2 id="coverage-explainer-title">Clear limits. Defined cover. Human review.</h2>
      <div className="coverage-explainer-grid">
        <article>
          <h3>Scheduled equipment</h3>
          <p>
            Eligible equipment declared for the production may be covered for
            accidental physical loss or damage when accepted under the policy.
            The sum insured should reflect eligible declared values. It is a
            maximum policy limit, not an automatic payout.
          </p>
        </article>
        <article>
          <h3>Interruption extra expenses</h3>
          <p>
            Reasonable eligible additional costs, such as replacement equipment
            rental or necessary rescheduling, may be considered after a covered
            interruption. The selected limit applies only to eligible costs.
          </p>
        </article>
        <article>
          <h3>Important exclusions</h3>
          <p>
            Delays, cancellations, lost box-office revenue, ordinary wear,
            pre-existing damage, undeclared equipment and every mechanical
            breakdown, theft, weather event or cast absence are not
            automatically covered.
          </p>
        </article>
      </div>
      <div className="deductible-example">
        <div>
          <span>Illustrative equipment deductible</span>
          <strong>{formatINR(deductibleConfig.equipmentRupees)}</strong>
          <span>Extra-expense deductible</span>
          <strong>{formatINR(deductibleConfig.extraExpenseRupees)}</strong>
        </div>
        <p>
          Hypothetical example only: covered, assessed equipment damage of{" "}
          <strong>{formatINR(150000)}</strong> less one illustrative{" "}
          <strong>{formatINR(deductibleConfig.equipmentRupees)}</strong>{" "}
          deductible leaves <strong>{formatINR(140000)}</strong> before any
          other applicable policy adjustments. This assumes the loss is covered
          and the deductible applies once to that loss.
        </p>
      </div>
      <p className="coverage-terms-note">
        All limits and deductibles shown are prototype configuration defaults.
        Eligibility, exclusions, deductibles, policy wording and underwriting
        approval determine any actual cover or claim assessment.
      </p>
    </section>
  );
}

function HomePage({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  return (
    <main className="cinema-scene" id="home">
      <SiteHeader
        onNotice={onNotice}
        onChooseProduct={onChooseProduct}
        menuOpen={menuOpen}
        setMenuOpen={setMenuOpen}
      />
      <div className="home-stage">
        <div className="home-decorations" aria-hidden="true">
          <img
            className="film-strip-art"
            src="/images/film-strip-reference.png"
            alt=""
          />
          <img
            className="clapperboard-art"
            src="/images/clapperboard-reference.png"
            alt=""
          />
        </div>
        <p className="home-side-note">
          <span className="note-icon" aria-hidden="true">✦</span>
          <span>IDEAS<br />PEOPLE<br />STORIES</span>
        </p>
        <p className="home-bottom-note">
          PROTECTING<br />THE NEXT BLOCKBUSTER
        </p>
        <section className="marquee" aria-labelledby="hero-title">
          <p className="eyebrow">INSURANCE FOR EVERY STORY</p>
          <h1 className="hero-title" id="hero-title" aria-label="CineShield">
            <span>Cine</span><strong>Shield</strong>
          </h1>
          <p className="hero-promise">
            FILM INSURANCE <span aria-hidden="true">|</span> RISK PROTECTION{" "}
            <span aria-hidden="true">|</span> A SAFER TOMORROW
          </p>
          <p className="hero-description">
            From the first shot to the final screen,
            <br />
            we help you protect what you create.
          </p>
          <div className="hero-actions">
            <button
              className="explore-button"
              type="button"
              onClick={onChooseProduct}
            >
              Explore Coverage <span aria-hidden="true">→</span>
            </button>
            <QuoteNavigationLink
              className="marquee-quote-button"
              to={{ pathname: "/quote/production", search: "", hash: "" }}
            >
              Get a Quote
            </QuoteNavigationLink>
          </div>
        </section>
      </div>
    </main>
  );
}

function ProductionOverview({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  return (
    <PageFrame
      onNotice={onNotice}
      onChooseProduct={onChooseProduct}
      menuOpen={menuOpen}
      setMenuOpen={setMenuOpen}
    >
      <main className="coverage-content">
        <Breadcrumbs
          items={[
            { label: "Home", to: "/" },
            { label: "CineShield Production" },
          ]}
        />
        <section className="coverage-heading">
          <p className="section-eyebrow">PRODUCTION INSURANCE CONCEPT</p>
          <h1>CineShield Production</h1>
          <p className="coverage-lead">
            Three illustrative plan levels for eligible production equipment
            and additional expenses following a covered production
            interruption. CineShield Box Office is a separate product.
          </p>
        </section>

        <div className="plan-grid">
          {productionPlans.map((plan, index) => (
            <article className="plan-card" key={plan.slug}>
              <div className="plan-card-topline">
                <span>PRODUCTION / 0{index + 1}</span>
                <span className="plan-tier">{plan.tier}</span>
              </div>
              <h2>{plan.name}</h2>
              <p className="plan-description">{plan.description}</p>
              <ul className="highlight-list">
                {plan.highlights.map((highlight) => (
                  <li key={highlight}>{highlight}</li>
                ))}
              </ul>
              <div className="limit-list">
                <div>
                  <span>Illustrative equipment limit</span>
                  <strong>{formatINR(plan.equipmentLimitRupees)}</strong>
                </div>
                <div>
                  <span>Illustrative extra-expense limit</span>
                  <strong>{formatINR(plan.extraExpenseLimitRupees)}</strong>
                </div>
                <div>
                  <span>Equipment deductible</span>
                  <strong>{formatINR(deductibleConfig.equipmentRupees)}</strong>
                </div>
                <div>
                  <span>Extra-expense deductible</span>
                  <strong>{formatINR(deductibleConfig.extraExpenseRupees)}</strong>
                </div>
              </div>
              <Link
                className="detail-button"
                to={`/coverage/${plan.slug}`}
              >
                View Details <span aria-hidden="true">→</span>
              </Link>
              <QuoteNavigationLink
                className="plan-quote-link"
                to={{ pathname: "/quote/production", search: `?plan=${encodeURIComponent(plan.slug)}`, hash: "" }}
              >
                Request a quote
              </QuoteNavigationLink>
            </article>
          ))}
        </div>

        <ProductionPlanComparison />
        <ProductionCoverageInfo />
        <CoverageDisclaimer />
        <section className="separate-product-callout">
          <div>
            <p className="section-eyebrow">A SEPARATE MAIN PRODUCT</p>
            <h2>CineShield Box Office</h2>
            <p>
              A distinct, hypothetical pre-release theatrical box-office
              protection concept—not a Production plan.
            </p>
          </div>
          <Link className="outline-link" to="/coverage/box-office">
            Explore Box Office <span aria-hidden="true">→</span>
          </Link>
        </section>
      </main>
    </PageFrame>
  );
}

function DetailSection({ number, title, children }) {
  return (
    <section className="detail-section">
      <span className="detail-section-number">{number}</span>
      <div>
        <h2>{title}</h2>
        {children}
      </div>
    </section>
  );
}

function ProductionPlanDetail({
  plan,
  onNotice,
  onChooseProduct,
  menuOpen,
  setMenuOpen,
}) {
  const otherPlans = productionPlans.filter(
    (otherPlan) => otherPlan.slug !== plan.slug,
  );

  return (
    <PageFrame
      onNotice={onNotice}
      onChooseProduct={onChooseProduct}
      menuOpen={menuOpen}
      setMenuOpen={setMenuOpen}
    >
      <main className="coverage-content detail-content">
        <Breadcrumbs
          items={[
            { label: "Home", to: "/" },
            { label: "CineShield Production", to: "/coverage/production" },
            { label: plan.name },
          ]}
        />
        <section className="detail-hero">
          <p className="section-eyebrow">
            CINESHIELD PRODUCTION / {plan.tier.toUpperCase()}
          </p>
          <h1>{plan.name}</h1>
          <p className="coverage-lead">{plan.description}</p>
          <p className="coverage-lead">{plan.intendedProfile}</p>
          <div className="detail-limit-chips">
            <div>
              <span>Illustrative equipment limit</span>
              <strong>{formatINR(plan.equipmentLimitRupees)}</strong>
            </div>
            <div>
              <span>Illustrative extra-expense limit</span>
              <strong>{formatINR(plan.extraExpenseLimitRupees)}</strong>
            </div>
            <div>
              <span>Equipment deductible</span>
              <strong>{formatINR(deductibleConfig.equipmentRupees)}</strong>
            </div>
            <div>
              <span>Extra-expense deductible</span>
              <strong>{formatINR(deductibleConfig.extraExpenseRupees)}</strong>
            </div>
          </div>
          <span className="illustrative-badge">ILLUSTRATIVE PROTOTYPE VALUES</span>
          <QuoteNavigationLink
            className="detail-button detail-quote-action"
            to={{ pathname: "/quote/production", search: `?plan=${encodeURIComponent(plan.slug)}`, hash: "" }}
          >
            Request a quote <span aria-hidden="true">→</span>
          </QuoteNavigationLink>
        </section>

        <div className="detail-body">
          <DetailSection number="01" title="What this plan is intended to cover">
            <p>
              CineShield Production {plan.tier} is an illustrative option for
              productions whose declared equipment and eligible
              interruption-related additional expenses fit within the limits
              shown above. The configured limits are maximums, not guaranteed
              payments. Only interests, locations, periods and causes
              accepted in final policy wording could be covered.
            </p>
          </DetailSection>

          <DetailSection number="02" title="What may be covered: equipment and accidental damage">
            <p>
              Eligible items may include cameras, lenses, lighting, sound
              equipment, grip gear and other production equipment specifically
              declared and accepted for the production. Specified accidental
              physical loss or damage may be considered, subject to ownership
              or responsibility, insured locations, security conditions,
              deductibles and the policy wording.
            </p>
            <p>
              The intended benefit is to address certain accidental physical
              damage risks to accepted production equipment; it does not
              remove the customer's responsibility to protect and document
              those items.
            </p>
            <p>
              A scheduled item is not automatically accepted simply because it
              appears in a quote. Potential exclusions or restrictions include
              the examples below. They require insurer confirmation and are
              not final policy wording.
            </p>
            <ul className="detail-bullets">
              {productionPotentialExclusions.map((exclusion) => (
                <li key={exclusion}>{exclusion}</li>
              ))}
            </ul>
          </DetailSection>

          <DetailSection number="03" title="Interruption expenses and what is not automatically covered">
            <p>
              If a covered event interrupts the insured production, reasonable
              and necessary additional expenses may be eligible when they are
              incurred to reduce or resume that interruption, supported by
              evidence, and accepted under the policy. The illustrative
              extra-expense limit for this plan is{" "}
              <strong>{formatINR(plan.extraExpenseLimitRupees)}</strong>.
            </p>
            <p>
              Eligible replacement-equipment hire or additional location costs
              are examples only. Ordinary production costs, delays without an
              insured trigger, lost revenue, missed release dates and
              production overruns are not automatically covered.{" "}
              {productionExtraExpenseTerms.waitingPeriodDays === null
                ? "No waiting period is configured; it requires insurer confirmation."
                : `The configured waiting period is ${productionExtraExpenseTerms.waitingPeriodDays} days.`}{" "}
              {productionExtraExpenseTerms.sublimits.length === 0
                ? "No extra-expense sublimits are configured; these require confirmation in approved wording."
                : `Configured extra-expense sublimits: ${productionExtraExpenseTerms.sublimits.join(", ")}.`}
            </p>
          </DetailSection>

          <DetailSection number="04" title="Coverage limits, deductibles and potential exclusions">
            <p>
              The configured equipment coverage limit is{" "}
              <strong>{formatINR(plan.equipmentLimitRupees)}</strong>, and the
              extra-expense limit is{" "}
              <strong>{formatINR(plan.extraExpenseLimitRupees)}</strong>. The
              equipment deductible is{" "}
              <strong>{formatINR(deductibleConfig.equipmentRupees)}</strong>;
              the extra-expense deductible is{" "}
              <strong>{formatINR(deductibleConfig.extraExpenseRupees)}</strong>.
              Each is an illustrative maximum or amount, not a promise of
              payment.
            </p>
            <p>
              Example only: an accepted eligible loss of{" "}
              {formatINR(150000)} less the configured{" "}
              {formatINR(deductibleConfig.equipmentRupees)} applicable
              deductible leaves a preliminary{" "}
              {formatINR(150000 - deductibleConfig.equipmentRupees)} before
              other adjustments, valuation and limits. An excluded loss or
              unaccepted item may receive no payment.
              {productionExtraExpenseTerms.sublimits.length === 0
                ? " Item-specific sublimits are not configured and require insurer confirmation."
                : ` Configured extra-expense sublimits: ${productionExtraExpenseTerms.sublimits.join(", ")}.`}
              {productionExtraExpenseTerms.waitingPeriodDays === null
                ? " No waiting period is configured and it requires insurer confirmation."
                : ` Configured waiting period: ${productionExtraExpenseTerms.waitingPeriodDays} days.`}
            </p>
          </DetailSection>

          <DetailSection number="05" title="Illustrative eligibility requirements">
            <ul className="detail-bullets">
              <li>Production and applicant details submitted for review.</li>
              <li>
                Complete equipment schedule, values and evidence of ownership
                or responsibility.
              </li>
              <li>
                Declared production dates, locations, activities, security and
                storage arrangements.
              </li>
              <li>
                Any underwriting information or risk controls requested before
                acceptance.
              </li>
            </ul>
            <p>
              Eligibility and acceptance are not guaranteed and may vary by
              production and final underwriting criteria.
            </p>
          </DetailSection>

          <DetailSection number="06" title="Reporting a claim">
            <ol className="detail-bullets ordered">
              <li>
                Protect people first, take reasonable steps to prevent further
                damage and contact the relevant authorities when appropriate.
              </li>
              <li>
                Notify the insurer or claims contact promptly in the manner
                and within the time required by the policy.
              </li>
              <li>
                Preserve damaged items where safe, and document the incident
                with photos, incident reports, equipment schedules, receipts
                and repair or replacement estimates.
              </li>
              <li>
                For an interruption expense, retain production logs, invoices,
                receipts, mitigation steps and records connecting the expense
                to the reported event.
              </li>
            </ol>
            <p>
              A report is not an admission of cover. The claim is assessed
              against the actual policy, evidence and applicable conditions.
            </p>
          </DetailSection>
          <DetailSection number="07" title="Your responsibilities before and during production">
            <ul className="detail-bullets">
              <li>Give complete and accurate production, loss-history and equipment information; accurate values can help reduce underinsurance and disputes.</li>
              <li>Keep an up-to-date inventory, ownership or rental records, invoices and photographs where available.</li>
              <li>Declare production dates, locations, equipment movements and security/storage arrangements; promptly report material changes and seek written acceptance where required.</li>
              <li>Understand that deductibles, configured limits and any confirmed sublimits affect claim assessment. Exclusions clarify which exposures are not priced or covered.</li>
            </ul>
          </DetailSection>
          <DetailSection number="08" title="Claims journey and assessment">
            <ol className="detail-bullets ordered">
              <li>Notify the insurer through the channel and within the period specified in the eventual policy.</li>
              <li>Provide the policy or quote reference, incident details, date, place and affected property.</li>
              <li>Submit relevant inventory, invoices, photographs, incident reports, repair estimates and eligible additional-expense records.</li>
              <li>The insurer checks declarations, accepted locations and dates, coverage triggers, evidence, exclusions and deductibles.</li>
              <li>Further information or an investigation may be requested; a qualified human reviewer assesses any flag.</li>
              <li>An authorized reviewer records a decision and reason. An approved settlement is calculated under accepted wording, limits and adjustments.</li>
            </ol>
            <p>Submitting a claim does not guarantee approval. This prototype does not provide operational claim reporting or settlement.</p>
          </DetailSection>
          <DetailSection number="09" title="Your responsibilities and consequences of non-compliance">
            <ul className="detail-bullets">
              <li><strong>Incorrect or incomplete information:</strong> clarification, correction or more underwriting may be needed. Material misrepresentation may have consequences only as permitted by the final policy and applicable law.</li>
              <li><strong>Undeclared equipment:</strong> an item may not be covered until accepted; a related claim may be declined if the final terms permit.</li>
              <li><strong>Security conditions or late notice:</strong> the insurer may investigate whether the condition or delay affected the loss or its handling. Any consequence depends on approved wording and law.</li>
              <li><strong>Excluded cause:</strong> a loss outside agreed coverage may be declined with the reason documented.</li>
              <li><strong>Suspected fraud or false evidence:</strong> refer for investigation and human assessment; denial, cancellation or legal consequences apply only where justified and legally permitted. Automated flags alone do not decide a claim or establish fraud.</li>
              <li><strong>Unapproved changes or unpaid premium:</strong> notify the insurer and obtain written acceptance for material changes. Cover may not commence, lapse or be cancelled only under agreed terms and applicable law.</li>
            </ul>
            <p>A minor correctable error does not automatically void an entire policy. Outcomes depend on materiality, relevance to the loss, final wording and applicable law.</p>
          </DetailSection>
          <DetailSection number="10" title="Policy period, changes, cancellation and termination">
            <p>
              No insured period starts through this quote prototype. If a
              future insurer issues cover, its accepted schedule would define
              start/end dates, commencement conditions, change approval,
              cancellation rights, premium consequences and termination.
              Notify the insurer before changing the production, equipment,
              locations or insured dates; do not assume a change is accepted
              until confirmed in writing.
            </p>
          </DetailSection>
          <DetailSection number="11" title="Frequently asked questions and example">
            <details className="term-faq">
              <summary>Does listing equipment in my quote mean it is insured?</summary>
              <p>No. The item must be declared, eligible and accepted under final policy terms.</p>
            </details>
            <details className="term-faq">
              <summary>Will every interruption or delay be paid?</summary>
              <p>No. An insured trigger and eligible, evidenced additional expense are required; lost revenue and ordinary costs are not automatically covered.</p>
            </details>
            <details className="term-faq">
              <summary>How does the deductible example work?</summary>
              <p>An illustrative accepted loss of {formatINR(150000)} less the equipment deductible of {formatINR(deductibleConfig.equipmentRupees)} gives {formatINR(150000 - deductibleConfig.equipmentRupees)} before other adjustments. This is not a settlement promise.</p>
            </details>
          </DetailSection>
          <DetailSection number="12" title="Important limitations and prototype status">
            <p>
              These are illustrative academic prototype terms, not approved
              policy wording or an actual insurance product. The example
              exclusions, eligibility, claim process, limits, deductibles,
              premium and underwriting rules require insurer, actuarial, legal
              and regulatory review. Approved wording and claim assessment
              would control any real coverage.
            </p>
          </DetailSection>
        </div>

        <ProductionCoverageInfo />
        <CoverageDisclaimer />
        <section className="other-plans">
          <div className="other-plans-heading">
            <div>
              <p className="section-eyebrow">EXPLORE THE PRODUCTION FAMILY</p>
              <h2>Compare other plans</h2>
            </div>
            <Link className="text-link" to="/coverage/production">
              All Production plans <span>→</span>
            </Link>
          </div>
          <div className="other-plan-links">
            {otherPlans.map((otherPlan) => (
              <Link
                className="other-plan-link"
                key={otherPlan.slug}
                to={`/coverage/${otherPlan.slug}`}
              >
                <span>{otherPlan.name}</span>
                <span aria-hidden="true">→</span>
              </Link>
            ))}
          </div>
        </section>
      </main>
    </PageFrame>
  );
}

function LegacyBoxOfficeDetail({
  onNotice,
  onChooseProduct,
  menuOpen,
  setMenuOpen,
}) {
  return (
    <PageFrame
      onNotice={onNotice}
      onChooseProduct={onChooseProduct}
      menuOpen={menuOpen}
      setMenuOpen={setMenuOpen}
    >
      <main className="coverage-content detail-content">
        <Breadcrumbs
          items={[
            { label: "Home", to: "/" },
            { label: "CineShield Box Office" },
          ]}
        />
        <section className="detail-hero box-office-hero">
          <p className="section-eyebrow">A SEPARATE PRODUCT CONCEPT</p>
          <h1>CineShield Box Office</h1>
          <p className="coverage-lead">
            A proposed pre-release theatrical box-office protection concept,
            separate from CineShield Production and its equipment plans.
          </p>
          <span className="illustrative-badge">
            HYPOTHETICAL TERMS / NOT AN INSURANCE OFFER
          </span>
        </section>

        <section className="box-office-example">
          <div className="example-heading">
            <span className="example-icon" aria-hidden="true">✦</span>
            <div>
              <p className="section-eyebrow">UNCONFIGURED PRODUCT TERMS</p>
              <h2>Key coverage parameters are not set</h2>
            </div>
          </div>
          <div className="example-metrics">
            <div>
              <span>Coverage trigger</span>
              <strong>Not configured</strong>
            </div>
            <div>
              <span>Payout cap</span>
              <strong>Not configured</strong>
            </div>
            <div>
              <span>Measurement period</span>
              <strong>Not configured</strong>
            </div>
          </div>
          <div className="formula-block">
            <span>SIMPLIFIED HYPOTHETICAL FORMULA</span>
            <p>
              No threshold, benefit cap, measurement period or payout
              calculation is configured. No claim amount is calculated.
            </p>
          </div>
        </section>

        <div className="detail-body">
          <DetailSection number="01" title="Overview and intended customer">
            <p>
              A hypothetical concept for a film producer or rights-holder
              seeking a pre-release financial protection arrangement tied to
              defined theatrical performance. It is separate from Production
              and does not use Production equipment limits or rating.
            </p>
          </DetailSection>
          <DetailSection number="02" title="Validation still required">
            <p>
              Threshold, maximum benefit, measurement period, trigger, pricing
              and payout formula are not configured. They require independent
              actuarial, legal, regulatory and insurer review.
            </p>
          </DetailSection>
          <DetailSection number="03" title="What is not covered; eligibility, territory and evidence">
            <p>
              A real product would need agreed applicant and film eligibility,
              territory, release dates and conditions before release.
              “Qualifying theatrical gross” must be defined in advance,
              including territory, currency, taxes, refunds, distributor and
              exhibitor shares, reporting sources and measurement dates.
              Delayed, cancelled or non-qualifying releases, unverified
              collections and reporting errors may be excluded or adjusted
              under final wording. This prototype does not cover or approve any
              release, shortfall or collection; the formula is not a coverage
              grant or payment promise.
            </p>
          </DetailSection>
          <DetailSection number="04" title="Illustrative reporting process">
            <ol className="detail-bullets ordered">
              <li>Notify the designated contact within any stated deadline.</li>
              <li>
                Provide release records and source statements for the defined
                theatrical receipts.
              </li>
              <li>
                Supply supporting distributor, exhibitor or auditor evidence
                requested for assessment.
              </li>
              <li>
                Allow the reported figures and any claim to be reviewed,
                reconciled or audited under any agreed audit rights and final
                policy terms.
              </li>
            </ol>
          </DetailSection>
          <DetailSection number="05" title="What the concept could address">
            <p>
              If designed and approved, the concept could respond to an
              agreed shortfall against a defined theatrical collection
              threshold, subject to all conditions, exclusions and evidence
              requirements. The displayed formula is a simplified academic
              illustration, not a validated actuarial design.
            </p>
          </DetailSection>
          <DetailSection number="06" title="Limits, measurement and hypothetical example">
            <p>
              Threshold, maximum payout, measurement period, qualifying revenue
              definition, covered territory, calculation adjustments,
              deductible, waiting period and sublimits remain unconfigured.
            </p>
          </DetailSection>
          <DetailSection number="07" title="Customer responsibilities and reporting">
            <ul className="detail-bullets">
              <li>Provide complete and accurate release, territory, distribution and collection information.</li>
              <li>Preserve distributor/exhibitor statements, settlement records, ticketing reports, tax/reconciliation records and auditor evidence as applicable.</li>
              <li>Meet only the reporting deadlines that would be stated in approved wording and promptly disclose material changes, corrections or data gaps.</li>
              <li>Understand that data definitions and exclusions must be agreed in advance to reduce disputes; this prototype cannot promise a lower premium, coverage or payment.</li>
            </ul>
          </DetailSection>
          <DetailSection number="08" title="Evidence review and claims journey">
            <ol className="detail-bullets ordered">
              <li>Notify the designated insurer contact through the agreed channel and deadline.</li>
              <li>Provide the policy reference, release and incident details, and reported gross by agreed territory and period.</li>
              <li>Submit distributor, exhibitor, ticketing, settlement and independent audit records required by the wording.</li>
              <li>The insurer verifies the source data, release conditions, measurement dates, exclusions and calculation.</li>
              <li>Additional information or an audit may be requested; an authorized human reviewer records the decision and reasons.</li>
              <li>Any approved settlement is determined only under the final accepted terms. Reporting a shortfall does not guarantee approval.</li>
            </ol>
            <p>An application may be submitted for human review, but no claim or policy workflow is enabled.</p>
          </DetailSection>
          <DetailSection number="09" title="Violations and possible consequences">
            <p>
              Incorrect, incomplete or late reporting may require correction,
              clarification or investigation. Material misrepresentation,
              deliberate false evidence or failure to meet a relevant
              reporting condition may have consequences only where justified
              by final wording and applicable law. A suspected issue requires
              human review; no automated flag alone establishes fraud or
              rejects a claim. Material changes to a release, territory or
              measurement schedule would need to be reported and accepted in
              writing. Premium non-payment may affect commencement or
              continuation only under the final terms and applicable law. A
              minor correctable error does not automatically void an entire
              policy.
            </p>
          </DetailSection>
          <DetailSection number="10" title="Period, changes, cancellation and termination">
            <p>
              The measurement period and insured period are not configured. A
              future product would need clear
              commencement, release, cancellation, change-notification and
              termination rules. Any such terms and premium consequences
              would be subject to approved wording and applicable law.
            </p>
          </DetailSection>
          <DetailSection number="11" title="Frequently asked questions">
            <details className="term-faq">
              <summary>What counts as qualifying theatrical gross?</summary>
              <p>It is not defined by this prototype. The parties would need to agree the metric, territory, currency, deductions, sources and dates before any coverage could be considered.</p>
            </details>
            <details className="term-faq">
              <summary>Does the formula guarantee a claim amount?</summary>
              <p>No. It is academic arithmetic only and does not account for policy wording, eligibility, verified data, exclusions or insurer assessment.</p>
            </details>
            <details className="term-faq">
              <summary>Can I submit a Box Office application?</summary>
              <p>Yes. It is an application for human review only and does not provide an offer, policy or claim payment.</p>
            </details>
          </DetailSection>
          <DetailSection number="12" title="Important limitations and prototype status">
            <p>
              CineShield Box Office is a separate academic prototype, not
              commercially available or approved insurance. No coverage
              trigger, payout formula, maximum payout, measurement period,
              eligibility, collection definition or approved exclusions are
              configured. The threshold, insured limit and premium rates are
              illustrative business rules only. These require insurer,
              actuarial, legal, regulatory and distribution review. An
              approval may create an active academic prototype policy record, not
              insurance coverage.
            </p>
          </DetailSection>
        </div>

        <CoverageDisclaimer />
        <section className="separate-product-callout">
          <div>
            <p className="section-eyebrow">THE OTHER MAIN PRODUCT</p>
            <h2>CineShield Production</h2>
            <p>
              Explore the separate Production product and compare its three
              illustrative plans.
            </p>
          </div>
          <Link className="outline-link" to="/coverage/production">
            Compare Production plans <span aria-hidden="true">→</span>
          </Link>
        </section>
        <section className="separate-product-callout">
          <div>
            <p className="section-eyebrow">BOX OFFICE APPLICATION</p>
            <h2>Submit for human review</h2>
            <p>Revenue declarations remain unverified and are not an offer of cover.</p>
          </div>
          <Link className="outline-link" to="/quote/box-office">
            Start application <span aria-hidden="true">→</span>
          </Link>
        </section>
      </main>
    </PageFrame>
  );
}

function BoxOfficeProductLanding({
  onNotice,
  onChooseProduct,
  menuOpen,
  setMenuOpen,
}) {
  const sectionLinks = [
    ["About", "about"],
    ["Eligibility", "eligibility"],
    ["Potential cover", "coverage"],
    ["Benefits", "benefits"],
    ["Revenue streams", "revenue"],
    ["Terms", "terms"],
    ["Premium", "premium"],
    ["Limits", "limits"],
    ["Exclusions", "exclusions"],
    ["Documents", "documents"],
    ["Claims", "claims"],
    ["Release changes", "release-changes"],
    ["Policy period", "policy-period"],
    ["Complaints", "complaints"],
    ["FAQs", "faqs"],
    ["Prototype limits", "prototype-limits"],
  ];
  const revenueLabels = {
    theatrical_distribution: "Theatrical distribution",
    ott_streaming: "OTT and streaming",
    satellite_television: "Satellite television",
    music_audio: "Music and audio",
    overseas_distribution: "Overseas distribution",
    regional_dubbing_remake: "Regional, dubbing and remake rights",
    other_rights: "Other specifically described rights",
  };
  const revenueDetails = {
    theatrical_distribution:
      "Primary basis: the producer's eligible net theatrical revenue, not automatically the box-office gross. A reviewer would need the signed distribution agreement, territory, exhibitor and distributor shares, taxes, refunds, approved expenses or other deductions, settlement statements and matching payment records. Only the producer's accepted entitlement would be considered; third-party shares are not the producer's revenue.",
    ott_streaming:
      "Could be considered only when the producer has an executed OTT or streaming licence and the specific right is expressly accepted. The reviewer would distinguish fixed licence fees from conditional bonuses, identify platform/distributor shares and deductions, confirm territory and currency, and reconcile the contract with platform statements and payment evidence.",
    satellite_television:
      "Could be considered only for an executed satellite or television licence expressly accepted for the relevant territory and period. The reviewer would check the producer's contractual share, any agent or distributor deductions, conditions, statements and payment records.",
    music_audio:
      "Could be considered only for expressly accepted film-related music or audio rights supported by signed licences and royalty statements. The reviewer would distinguish the producer's entitlement from composer, publisher, label or collection-society shares and reconcile permitted deductions and payments.",
    overseas_distribution:
      "A foreign-territory deal is not automatically included. The reviewer would need the executed territory-specific agreement, the producer's net share, local distributor/exhibitor deductions, settlement evidence, currency and an approved conversion method.",
    regional_dubbing_remake:
      "A dubbing, remake or adaptation receipt would need an executed agreement and express acceptance. The reviewer would confirm the rights granted, territory, payment conditions, third-party participation and evidence of amounts due and received.",
    other_rights:
      "Any other film-related right must be identified, supported by an executed contract and expressly accepted. Its territory, currency, third-party shares, deductions and evidence would need review.",
  };
  const termExamples = {
    "Coverage trigger and qualifying loss": {
      treatment: "Proposed for the academic model: compare eligible measured revenue with an approved benchmark, then test the stated qualifying-loss conditions and exclusions.",
      example: "A film reports less revenue than its benchmark, but a postponed release may not meet the eventual trigger. The difference alone does not establish a covered loss.",
    },
    "Revenue benchmark and measurement method": {
      treatment: "The benchmark and measurement method would be agreed and recorded before any hypothetical cover; the model has no approved benchmark formula.",
      example: "A benchmark might use signed revenue contracts and a defined theatrical period, rather than an unsupported forecast. The selected basis still requires formal approval.",
    },
    "Premium rate and risk factors": {
      treatment: "The reviewer-only premium illustration applies the configured academic base rate and the multiplier mapped to the existing risk category. Neither is actuarially validated.",
      example: "An insufficient-data risk assessment cannot be used to calculate a premium. A reviewer must first have an assessed risk result.",
    },
    "Insured limit and maximum benefit": {
      treatment: "The limit would cap any amount otherwise payable under the approved formula; it is not the benchmark, projected revenue or guaranteed payment.",
      example: "If an illustrative formula gives ₹3.6 crore after a deductible and the limit is ₹3 crore, the arithmetic cap is ₹3 crore before any other policy conditions.",
    },
    "Deductible, retention and waiting period": {
      treatment: "Proposed for the academic model: a configurable percentage deductible applied to otherwise eligible loss. No commercial percentage or waiting period is approved.",
      example: "A hypothetical 10% deductible on ₹4 crore of otherwise eligible loss leaves ₹3.6 crore before the illustrative limit cap.",
    },
    "Policy dates and measurement period": {
      treatment: "Policy start/end dates determine the proposed period of insurance; the revenue measurement period is a separate window used to measure accepted revenue.",
      example: "A policy might start before release while its measurement window begins on release day. Those dates need not be the same and neither is configured here.",
    },
    "Premium payment conditions": {
      treatment: "Payment method, due date, taxes and any effect of non-payment would have to be stated in approved wording. This prototype does not accept payment.",
      example: "An application marked submitted is not evidence that premium was paid or cover began.",
    },
    "Claim notice and decision timelines": {
      treatment: "Reporting deadlines, required notices and decision service standards must be formally set; none is promised by this prototype.",
      example: "A customer should preserve a dated notification and the revenue statements available at the time, then follow only the deadline in any future issued wording.",
    },
    "Territories, currencies and eligible revenue sources": {
      treatment: "The policy would list accepted territories, currencies, contracts and conversion sources. No territory or conversion method is approved here.",
      example: "A USD platform receipt cannot be combined with INR receipts until the accepted source, conversion date and exchange-rate reference are specified.",
    },
    "Exclusions and policy conditions": {
      treatment: "The final wording must identify exclusions, customer duties and proportionate consequences. This prototype does not define an insurer-approved exclusion list.",
      example: "An unsigned rights deal or duplicate statement may be excluded from a calculation or require reconciliation; the final treatment must be stated in the wording.",
    },
    "Cancellation and renewal": {
      treatment: "Who may cancel, notice, refunds, renewal availability and the effect on outstanding claims require formal terms and applicable-law review.",
      example: "A request to cancel after a release-date change would need review under the future policy; this page cannot end or renew cover.",
    },
    "Complaints, disputes and appeals": {
      treatment: "A real product would need a published contact, review stages, response expectations and any available escalation route before offer.",
      example: "A customer disputing a revenue reconciliation would need a route to provide source records and ask for review; that route is not operational here.",
    },
  };
  const documentDetails = {
    final_budget: "Applicant/production company supplies the itemized budget. A reviewer could compare it with financing and declared exposure; the reference is not an uploaded or verified file.",
    producer_authority: "Applicant supplies company, identity and authorization evidence. A reviewer checks who may apply and act for the production.",
    rights_control: "Applicant supplies ownership/control and revenue-rights evidence. A reviewer checks the applicant's documented financial interest and entitlement.",
    theatrical_distribution: "Applicant supplies the signed agreement. A reviewer checks territories, producer net share, deductions, conditions, dates and reporting sources.",
    release_confirmation: "Applicant supplies distributor or exhibitor confirmation and the dated release plan. A reviewer checks the declared market and proposed measurement dates.",
    financing_records: "Applicant supplies financing agreements and supporting records. A reviewer assesses whether the declared financing position is documented.",
    other_licenses: "Applicant supplies signed OTT, satellite, music or other rights agreements if relevant. Each stream still needs express acceptance.",
    other_underwriting: "Applicant supplies additional records if requested. The reviewer should identify the question the requested evidence is intended to address.",
  };
  const comparisonRows = [
    ["Eligible producer net theatrical revenue", "Could be considered when the signed distribution terms, producer's entitlement, accepted territory and deductions are documented.", "Gross box-office collections or distributor/exhibitor shares are not automatically the producer's eligible net revenue."],
    ["Contracted OTT, satellite or music rights", "Could be considered only where the executed agreement and specific stream are expressly accepted.", "A contract entry alone does not confirm acceptance, qualifying revenue or payment."],
    ["Unverified forecasts", "May be disclosed as forecasts for underwriting context and kept distinct from contracted receipts.", "Forecasts are not verified revenue and do not automatically form part of the accepted benchmark or measured revenue."],
    ["Unsigned rights deals", "Can be identified as proposed or conditional and supported with available negotiation status.", "Unsigned or speculative deals are not automatically accepted contracted revenue."],
    ["Third-party revenue and shares", "The reviewer could assess the producer's documented contractual share after agreed deductions.", "Exhibitor, distributor, agent, rights-holder or other third-party shares are not automatically the producer's revenue."],
    ["Duplicate receipts or statements", "Could be reconciled using source identifiers, contract periods and payment records.", "The same receipt counted in more than one stream or report cannot be counted twice in an accepted calculation."],
    ["Production-cost overruns", "May be relevant background for underwriting if requested.", "Higher production costs are not themselves a revenue shortfall and do not automatically create a payable loss."],
    ["Unmet policy conditions or unsupported evidence", "A reviewer would identify the missing condition or evidence and request clarification where appropriate.", "A revenue difference does not qualify automatically when an applicable trigger, condition, evidence requirement or exclusion is not satisfied."],
  ];

  return (
    <PageFrame
      onNotice={onNotice}
      onChooseProduct={onChooseProduct}
      menuOpen={menuOpen}
      setMenuOpen={setMenuOpen}
    >
      <main className="coverage-content detail-content box-office-product">
        <Breadcrumbs
          items={[
            { label: "Home", to: "/" },
            { label: "CineShield Box Office" },
          ]}
        />
        <section className="detail-hero box-office-hero" aria-labelledby="box-office-title">
          <p className="section-eyebrow">FILM REVENUE PROTECTION / PRODUCT CONCEPT</p>
          <h1 id="box-office-title">
            {boxOfficeConfig.productName}{" "}
            <span>— {boxOfficeConfig.tagline}</span>
          </h1>
          <p className="coverage-lead">
            A proposed way to assess whether a producer's eligible net
            theatrical revenue falls below an approved benchmark. Contracted
            OTT, satellite and music-rights revenue could be considered only
            when expressly accepted.
          </p>
          <div className="box-office-hero-actions">
            <a className="detail-button" href="#eligibility">Check eligibility</a>
            <Link className="outline-link" to="/quote/box-office">Start application</Link>
          </div>
          <p className="box-office-prototype-banner" role="note">
            <strong>Academic prototype—not an insurance offer.</strong> The
            model is not approved for sale. Applying does not create coverage,
            bind an insurer, guarantee an offer or guarantee a payout.
          </p>
        </section>

        <nav className="box-office-section-nav" aria-label="Box Office product sections">
          <span>On this page</span>
          {sectionLinks.map(([label, id]) => (
            <a key={id} href={`#${id}`}>{label}</a>
          ))}
        </nav>

        <section className="box-office-section box-office-overview" id="about">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">01 / THE IDEA</p>
            <h2>Revenue protection, explained simply</h2>
            <p>
              If designed and approved, the policy would set out which film
              revenue sources count, how they are measured and what event could
              qualify as a shortfall. A claim could be considered only against
              those agreed terms and evidence—not simply because a film earns
              less than expected.
            </p>
          </header>
          <div className="box-office-summary-grid">
            <article className="box-office-summary-card">
              <span className="box-office-card-mark" aria-hidden="true">01</span>
              <h3>Who it is for</h3>
              <p>Film producers, production companies or rights-holders who can show authority and a financial or legal interest in the film’s declared revenue.</p>
            </article>
            <article className="box-office-summary-card">
              <span className="box-office-card-mark" aria-hidden="true">02</span>
              <h3>Financial interest</h3>
              <p>The producer's or production company's documented financial interest in eligible film revenue—not the film's total gross or other parties' shares.</p>
            </article>
            <article className="box-office-summary-card">
              <span className="box-office-card-mark" aria-hidden="true">03</span>
              <h3>Human assessment</h3>
              <p>An application would be assessed by a human underwriter. Submission is not acceptance, a binding offer, an issued policy or a claim decision.</p>
            </article>
          </div>
        </section>

        <section className="box-office-section" id="eligibility">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">02 / BEFORE APPLYING</p>
            <h2>Check eligibility</h2>
            <p>Final eligibility rules have not been approved. These are the kinds of facts a future insurer may need to assess—not automatic pass/fail criteria.</p>
          </header>
          <div className="box-office-two-column">
            <article className="box-office-info-card">
              <h3>Applicant and film</h3>
              <ul className="detail-bullets">
                {boxOfficeConfig.eligibilitySummary.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </article>
            <article className="box-office-info-card box-office-checklist-card">
              <h3>Before you apply</h3>
              <ul className="box-office-checklist">
                {boxOfficeConfig.beforeYouApply.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </article>
          </div>
          <p className="box-office-inline-notice"><strong>Pending formal product approval:</strong> final applicant authority, eligible film stage, minimum evidence and eligible markets must be specified. A reviewer assesses the documents; an application or screening flag does not create coverage.</p>
        </section>

        <section className="box-office-section" id="coverage">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">03 / PROPOSED COVERAGE</p>
            <h2>What could be protected?</h2>
            <p>The concept is designed to assess a defined shortfall in the producer's eligible net theatrical revenue. A shortfall is an arithmetic difference; it becomes a payable insured loss only if the approved trigger, qualifying-loss conditions, evidence, exclusions and other policy terms are satisfied.</p>
          </header>
          <div className="box-office-callout-grid">
            <article className="box-office-highlight-card">
              <h3>Proposed basis</h3>
              <p><strong>Proposed for the academic model:</strong> compare an approved benchmark with eligible revenue measured over defined dates. The benchmark, qualifying-loss conditions and final formula still require formal approval.</p>
            </article>
            <article className="box-office-highlight-card">
              <h3>Why exact wording matters</h3>
              <p>This does not guarantee box-office success, all film revenue, recovery of production costs or payment of the measured difference. The producer's eligible net share—not third-party gross receipts—is the primary proposed revenue basis.</p>
            </article>
          </div>
        </section>

        <section className="box-office-section" id="benefits">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">04 / PROPOSED CUSTOMER BENEFITS</p>
            <h2>A clearer framework for film revenue risk</h2>
            <p>These proposed benefits describe a process the product is intended to assess. They are not guaranteed compensation, claim acceptance or insurer-approved commercial terms.</p>
          </header>
          <div className="box-office-benefit-grid">
            {boxOfficeConfig.proposedBenefits.map((benefit, index) => (
              <article className="box-office-benefit-card" key={benefit.title}>
                <span>{String(index + 1).padStart(2, "0")}</span>
                <h3>{benefit.title}</h3>
                <p>{benefit.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="box-office-section" id="revenue">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">05 / REVENUE SOURCES</p>
            <h2>Revenue streams that could be considered</h2>
            <p>Entering a contract does not make that income covered. The insurer would need to accept the specific right, territory, currency, contract and evidence in the policy.</p>
          </header>
          <div className="box-office-revenue-grid">
            {boxOfficeConfig.revenueCategories.map((category) => (
              <article className="box-office-revenue-card" key={category}>
                <h3>{revenueLabels[category] ?? category.replaceAll("_", " ")}</h3>
                <p>{boxOfficeConfig.revenueStreamDefinitions[category]}</p>
                <p>{revenueDetails[category]}</p>
              </article>
            ))}
          </div>
          <p className="box-office-inline-notice">
            In this prototype, contracted, conditional and forecast amounts are
            recorded separately. Forecast/conditional entries are not included
            in the self-declared contracted INR subtotal. No revenue is verified
            or treated as qualifying; currency conversion is not configured.
          </p>
        </section>

        <section className="box-office-section" id="terms">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">06 / POLICY TERMS AND CONDITIONS</p>
            <h2>Terms a customer should understand</h2>
            <p>Each accordion explains the proposed academic treatment, a practical example, what to keep, and the decision still requiring formal product approval. These are not binding policy terms.</p>
          </header>
          <div className="box-office-terms-grid">
            {boxOfficeConfig.unresolvedTerms.map((term) => (
              <details className="box-office-term" key={term.term}>
                <summary>{term.term}</summary>
                <p><strong>What it means:</strong> {term.meaning}</p>
                <p><strong>Proposed for the academic model:</strong> {termExamples[term.term]?.treatment}</p>
                <p><strong>Illustrative example:</strong> {termExamples[term.term]?.example}</p>
                <p><strong>Why it matters:</strong> {term.whyItMatters}</p>
                <p><strong>What you should do:</strong> {term.customerAction}</p>
                <p><strong>What the insurer would assess:</strong> {term.insurerAssessment}</p>
                <p><strong>Evidence that may be needed:</strong> {term.evidence}</p>
                <p><strong>If the requirement is not met:</strong> {term.ifNotMet}</p>
                <p className="pending-term"><strong>Pending formal product approval:</strong> {term.pending}</p>
              </details>
            ))}
          </div>
          <p className="box-office-inline-notice">If information is incomplete, a reviewer may ask for clarification. Any restriction or claim consequence must be stated in approved wording and applied consistently with applicable law; this prototype makes no such decision.</p>
        </section>

        <section className="box-office-section" id="premium">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">07 / PREMIUM</p>
            <h2>How would the premium be calculated?</h2>
            <p><strong>Proposed for the academic model:</strong> the reviewer-only illustration uses insured limit × configured base rate × the multiplier associated with the existing risk category. These assumptions are not actuarially validated, and no customer quote is available.</p>
          </header>
          <div className="box-office-premium-panel">
            <div>
              <h3>Formula and illustrative example</h3>
              <p><strong>Illustrative Premium = Insured Limit × Configured Base Rate × Risk-Category Multiplier.</strong> The values are configuration inputs, not insurer-approved pricing.</p>
              <div className="box-office-formula-example">
                <strong>Illustrative example—not actuarially validated</strong>
                <p>₹3 crore × 8% × 1.25 = <b>₹30 lakh</b>.</p>
                <small>All three inputs are hypothetical assumptions used only to demonstrate multiplication. This is not a premium quote, offer or amount payable.</small>
              </div>
              <p>Formal approval still requires actuarial validation of the base rate and risk factors, including how rights, financing, release certainty, territories and evidence affect the rating.</p>
            </div>
            <div>
              <h3>Payment and start of cover</h3>
              <p><strong>Pending formal product approval:</strong> payment method, due date, taxes, instalments and the effect of non-payment must be decided. This prototype has no payment provider and cannot accept premium.</p>
            </div>
          </div>
          <p className="box-office-inline-notice">Any reviewer-only draft arithmetic in the application workflow is an internal illustration, not an authoritative rate, quote or offer.</p>
        </section>

        <section className="box-office-section" id="limits">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">08 / LIMITS AND SHORTFALL</p>
            <h2>Limits, deductibles and payout calculation</h2>
            <p><strong>Proposed for the academic model:</strong> an eligible measured-revenue shortfall may be assessed against an approved benchmark. Any amount would remain subject to the qualifying-loss conditions, exclusions and approved formula.</p>
          </header>
          <div className="box-office-term-status-grid">
            {[
              ["Coverage trigger / qualifying loss", "The measured revenue must fall below an approved benchmark and satisfy defined qualifying-loss conditions. Trigger, causation and exclusions need approval."],
              ["Accepted benchmark", "A human underwriter would approve and document its basis, source records, deductions, territories and period."],
              ["Insured limit / maximum benefit", "Any amount is capped by the configured insured limit and approved payout formula; neither is configured here."],
              ["Deductible / retention / waiting period", "Proposed for the academic model: a configurable percentage deductible on otherwise eligible loss. No commercial percentage or waiting period is approved."],
              ["Measurement dates and revenue basis", "The primary proposed basis is eligible net theatrical revenue, with other contracted streams only if accepted. Dates and deductions need approval."],
            ].map(([label, meaning]) => (
              <article key={label}>
                <h3>{label}</h3>
                <p>{meaning}</p>
                <strong>Pending formal product approval</strong>
              </article>
            ))}
          </div>
          <aside className="box-office-example-card" aria-labelledby="hypothetical-example-title">
            <p className="section-eyebrow">ACADEMIC EXAMPLE / NOT ACTUARIALLY VALIDATED</p>
            <h3 id="hypothetical-example-title">A shortfall is not automatically a payable claim</h3>
            <p>{boxOfficeConfig.hypotheticalExample.note}</p>
            <div className="box-office-example-steps">
              <div><span>Producer’s declared revenue</span><strong>{formatINR(boxOfficeConfig.hypotheticalExample.declaredRevenueRupees)}</strong><small>Applicant declaration; not verified.</small></div>
              <div><span>Hypothetical accepted benchmark</span><strong>{formatINR(boxOfficeConfig.hypotheticalExample.acceptedBenchmarkRupees)}</strong><small>Would require separate insurer acceptance.</small></div>
              <div><span>Hypothetical measured revenue</span><strong>{formatINR(boxOfficeConfig.hypotheticalExample.measuredRevenueRupees)}</strong><small>Would require verified evidence and agreed dates.</small></div>
              <div><span>Arithmetic shortfall only</span><strong>{formatINR(boxOfficeConfig.hypotheticalExample.acceptedBenchmarkRupees - boxOfficeConfig.hypotheticalExample.measuredRevenueRupees)}</strong><small>Not a claim decision or payout.</small></div>
            </div>
            <div className="box-office-payout-example">
              <p className="section-eyebrow">SEPARATE PAYOUT ARITHMETIC / HYPOTHETICAL ONLY</p>
              <p>Assume solely for illustration that the full ₹4 crore arithmetic shortfall has first been established as otherwise eligible loss, that a hypothetical 10% deductible applies, and that the limit is ₹3 crore:</p>
              <ol>
                <li>Illustrative deductible: ₹4 crore × 10% = ₹40 lakh.</li>
                <li>After that assumed deductible: ₹4 crore − ₹40 lakh = ₹3.6 crore.</li>
                <li>After the assumed ₹3 crore limit: the arithmetic cap is ₹3 crore.</li>
              </ol>
              <strong>This is not a payable claim or proposed approved formula. A qualifying insured loss, final policy wording, approved calculation method, evidence and human claims decision must come first.</strong>
            </div>
          </aside>
        </section>

        <section className="box-office-section" id="exclusions">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">09 / COVERED VS. NOT COVERED</p>
            <h2>What may qualify—and what is not automatically included</h2>
            <p>No final covered-loss grant or exclusion list is configured. This comparison illustrates issues a final contract would need to resolve.</p>
          </header>
          <div className="box-office-table-scroll" role="region" aria-label="Potential revenue treatment comparison" tabIndex="0">
            <table className="box-office-comparison-table">
              <thead><tr><th scope="col">Scenario</th><th scope="col">Could be considered only if</th><th scope="col">Not automatically covered</th></tr></thead>
              <tbody>
                {comparisonRows.map(([scenario, potentialTreatment, notAutomaticallyCovered]) => (
                  <tr key={scenario}>
                    <th scope="row">{scenario}</th>
                    <td>{potentialTreatment}</td>
                    <td>{notAutomaticallyCovered}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="box-office-inline-notice">These are practical distinctions for discussion, not an insurer-approved coverage grant or exclusion list. The final wording must define eligible revenue and conditions. Unsupported or inconsistent information may prompt human review; this prototype makes no fraud or claim decision.</p>
        </section>

        <section className="box-office-section" id="documents">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">10 / DOCUMENTS AND RESPONSIBILITIES</p>
            <h2>What to prepare and what you must do</h2>
            <p>The application checklist shows proposed information for review. A reference is not an uploaded, received or verified document.</p>
          </header>
          <div className="box-office-two-column">
            <article className="box-office-info-card">
              <h3>Proposed document checklist</h3>
              <ul className="box-office-document-list">
                {boxOfficeConfig.requiredDocuments.map((document) => (
                  <li key={document.id}>
                    <span>{document.label}</span>
                    <p>{documentDetails[document.id]}</p>
                    <small>{document.mandatory ? "Proposed review requirement" : "If applicable / if requested"}</small>
                  </li>
                ))}
              </ul>
            </article>
            <article className="box-office-info-card box-office-checklist-card">
              <h3>Customer responsibilities checklist</h3>
              <ul className="box-office-checklist">
                {boxOfficeConfig.customerResponsibilities.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </article>
          </div>
          <p className="box-office-inline-notice">A document reference or application status does not mean a file was uploaded, received, verified or accepted. A human reviewer would compare evidence with the application and request clarification where appropriate. Any consequences would depend on approved wording and applicable law.</p>
        </section>

        <section className="box-office-section" id="claims">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">11 / CLAIMS</p>
            <h2>How a claim would be assessed</h2>
            <p>This describes a proposed process only. The prototype cannot open or settle a Box Office claim.</p>
          </header>
          <ol className="box-office-claim-flow">
            {boxOfficeConfig.proposedClaimSteps.map((step, index) => (
              <li key={step}><span>{index + 1}</span><p>{step}</p></li>
            ))}
          </ol>
          <div className="box-office-two-column box-office-claim-amounts">
            <article className="box-office-info-card">
              <h3>Claimed amount</h3>
              <p>The amount a customer reports and supports when submitting a claim. It is an allegation for review, not a verified loss or payment decision.</p>
            </article>
            <article className="box-office-info-card">
              <h3>Verified eligible loss and approved payout</h3>
              <p>A reviewer would reconcile evidence and apply the issued wording to identify any eligible loss. An authorized human decision-maker would then decide whether any payout is approved, subject to limit, deductible and all policy terms. Neither step nor payment is operational in this prototype.</p>
            </article>
          </div>
          <p className="box-office-inline-notice">A shortfall report does not mean a claim is eligible. The insurer would need to verify the issued policy, accepted rights, release and measurement conditions, source records, exclusions and any applicable limit or deductible before a human decision.</p>
        </section>

        <section className="box-office-section" id="release-changes">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">12 / RELEASE DATE CHANGES</p>
            <h2>What if the film release moves?</h2>
            <p>Tell the reviewer about a proposed date change through the application page. A request requires human underwriting review; it does not automatically amend the accepted release plan or coverage.</p>
          </header>
          <div className="box-office-two-column">
            <article className="box-office-info-card">
              <h3>Why it matters</h3>
              <p>A postponement, cancellation or rights change may affect underwriting, the qualifying-loss conditions and the agreed revenue measurement period. The final wording must say how notice and amendments work. A request does not automatically change the policy.</p>
            </article>
            <article className="box-office-info-card">
              <h3>What to provide</h3>
              <p>Give the old and proposed dates, affected territories and formats, distributor confirmation, reason for the change and any revised rights agreements. A reviewer should record the decision; do not treat a schedule as changed until formally confirmed.</p>
            </article>
          </div>
          <p className="box-office-inline-notice"><strong>Pending formal product approval:</strong> notification deadline, materiality threshold, decision authority and whether the measurement period can be amended. The policy period (when cover would run) is distinct from the measurement period (the dates whose accepted revenue is assessed).</p>
        </section>

        <section className="box-office-section" id="policy-period">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">13 / POLICY PERIOD AND ENDING COVER</p>
            <h2>Start date, end date, cancellation and renewal</h2>
            <p>There is no insured period attached to an application. Do not rely on application dates or planning reminders as proof of insurance.</p>
          </header>
          <div className="box-office-term-status-grid">
            {[
              ["Policy start and end dates", "The dates an issued policy would be in force. Not configured; application dates are not cover dates."],
              ["Revenue measurement period", "Separate dates used to assess accepted revenue. Not configured; it may differ from the policy period."],
              ["Premium deadlines and payment effect", "Due date, method, taxes and consequences of non-payment require approved terms. This prototype accepts no payment."],
              ["Cancellation and termination", "Who may end cover, notice, refunds and outstanding-claim treatment require formal terms and legal review."],
              ["Renewal", "Whether renewal is available and what fresh underwriting is required must be decided. No automatic renewal is implied."],
            ].map(([label, text]) => <article key={label}><h3>{label}</h3><p>{text}</p></article>)}
          </div>
        </section>

        <section className="box-office-section" id="complaints">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">14 / COMPLAINTS AND DISPUTES</p>
            <h2>How can I challenge a decision?</h2>
            <p>No complaint, dispute or appeal route is operational. A future product would need a named contact, how to submit supporting records, review stages, response expectations and any available independent or external escalation before it could be offered.</p>
          </header>
          <p className="box-office-inline-notice"><strong>Pending formal product approval:</strong> complaint contact and channel, which decisions can be challenged, review independence, response standards, time limits and any external escalation route.</p>
        </section>

        <section className="box-office-section" id="faqs">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">15 / FREQUENTLY ASKED QUESTIONS</p>
            <h2>Quick answers</h2>
          </header>
          <div className="box-office-faq-list">
            <details className="box-office-term"><summary>Does this application protect my film now?</summary><p>No. It records an application for review. It does not create insurance or confirm that an insurer will make an offer.</p></details>
            <details className="box-office-term"><summary>Are all revenue sources in my application covered?</summary><p>No. Entering a revenue stream is a declaration only. A future policy would have to identify each accepted source, territory, currency and method of measurement.</p></details>
            <details className="box-office-term"><summary>Does a revenue shortfall mean the insurer pays the difference?</summary><p>No. A shortfall is only arithmetic until the trigger, accepted benchmark, measured eligible revenue, exclusions, limit and deductible are applied under final wording and evidence is reviewed.</p></details>
            <details className="box-office-term"><summary>Can I see a premium or pay for cover here?</summary><p>No customer premium is configured and there is no payment provider. Reviewer-only draft arithmetic is not an offer. No payment should be made through this prototype.</p></details>
            <details className="box-office-term"><summary>Can I submit or track an application?</summary><p>Yes. Sign in to submit and see your account-owned application status. Statuses are administrative and do not mean a policy has been issued.</p></details>
            <details className="box-office-term"><summary>What happens if a required document is missing?</summary><p>The reviewer may request more information. References are not file uploads or verification, and any final consequence would depend on the wording and applicable law.</p></details>
            <details className="box-office-term"><summary>How are disputes or claim appeals handled?</summary><p>No complaints or appeals process is configured yet. A future product must publish the applicable process before it is offered.</p></details>
          </div>
        </section>

        <section className="box-office-section box-office-prototype-section" id="prototype-limits">
          <header className="box-office-section-heading">
            <p className="section-eyebrow">16 / PROTOTYPE LIMITATIONS</p>
            <h2>Important before you apply</h2>
            <p>{boxOfficeConfig.terms.find(({ heading }) => heading === "Prototype status and no offer")?.text}</p>
          </header>
          <div className="box-office-two-column">
            <article className="box-office-info-card">
              <h3>What the page proposes</h3>
              <p>Eligible net theatrical revenue as the primary basis; expressly accepted contracted OTT, satellite and music rights as possible additional streams; a benchmark shortfall trigger; an insured-limit cap; and a configurable percentage deductible.</p>
            </article>
            <article className="box-office-info-card">
              <h3>What remains to be approved</h3>
              <p>Trigger and qualifying-loss conditions, benchmark method, rate and risk factors, limit and payout formula, deductible, policy and measurement dates, payment and reporting rules, territories, currencies, exclusions, cancellation, renewal, complaints and appeals.</p>
            </article>
          </div>
          <p className="box-office-inline-notice">Human underwriting and claims review are required in the proposed model. This application workflow does not calculate an authoritative premium or claim, accept payment, issue a policy, verify revenue, or settle a claim. Submission creates neither cover nor a binding offer nor a guaranteed payout.</p>
        </section>

        <CoverageDisclaimer />
        <section className="separate-product-callout">
          <div>
            <p className="section-eyebrow">KEEP PRODUCTS SEPARATE</p>
            <h2>CineShield Production</h2>
            <p>Production protects eligible production equipment and related extra expenses under separate illustrative plans. It does not use this Box Office concept’s revenue declarations.</p>
          </div>
          <Link className="outline-link" to="/coverage/production">Explore Production plans <span aria-hidden="true">→</span></Link>
        </section>
        <section className="box-office-apply-callout">
          <div><p className="section-eyebrow">READY TO SHARE YOUR DETAILS?</p><h2>Start a Box Office application</h2><p>Submit for human review only. Sign-in, terms acknowledgement and account ownership remain part of the existing workflow.</p></div>
          <Link className="detail-button" to="/quote/box-office">Start application <span aria-hidden="true">→</span></Link>
        </section>
      </main>
    </PageFrame>
  );
}

async function apiRequest(path, options = {}) {
  const headers = new Headers(options.headers);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(`/api/${path}`, {
    ...options,
    credentials: "same-origin",
    headers,
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The server returned an unreadable response.");
  }
  if (!response.ok) {
    const error = new Error(result.error ?? "The request could not be completed.");
    error.status = response.status;
    error.validationErrors = result.validationErrors ?? [];
    if (response.status === 401) {
      window.dispatchEvent(new Event("cineshield:session-expired"));
    }
    throw error;
  }
  return result;
}

function formatOptionalMoney(amount, currency, fallback = "Not provided") {
  if (!Number.isSafeInteger(amount)) return fallback;
  return `${amount.toLocaleString()} ${currency || "Currency not provided"}`;
}

function newRevenueStream() {
  return {
    category: "theatrical_distribution",
    classification: "contracted",
    currency: "INR",
    grossAmount: "",
    producerShareAmount: "",
    deductionsAmount: "0",
    agreementReference: "",
    counterparty: "",
    territory: "",
    evidenceReference: "",
  };
}

function BoxOfficeApplicationPage({
  onNotice,
  onChooseProduct,
  menuOpen,
  setMenuOpen,
}) {
  const navigate = useNavigate();
  const submissionIdRef = useRef(null);
  const [config, setConfig] = useState(null);
  const [user, setUser] = useState(null);
  const [form, setForm] = useState({
    applicant: { name: "", email: "", phone: "", company: "", role: "" },
    film: {
      title: "",
      type: "Feature film",
      genre: "",
      language: "",
      productionCompany: "",
      directorName: "",
      producerNames: "",
      castNames: "",
      territory: "",
      productionBudgetRupees: "",
      productionStatus: "",
      ownershipInterest: "",
      financingSummary: "",
      priorFilmHistory: "",
    },
    release: {
      theatricalDate: "",
      dateCertainty: "tentative",
      distributor: "",
      evidenceReference: "",
      schedule: [],
    },
    collectionHistory: "",
    revenueStreams: [newRevenueStream()],
    documentReferences: [],
  });
  const [acknowledgements, setAcknowledgements] = useState([]);
  const [error, setError] = useState("");
  const [validationErrors, setValidationErrors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  async function loadConfiguration() {
    setLoading(true);
    setError("");
    try {
      const loadedConfig = await apiRequest("box-office/config");
      setConfig(loadedConfig);
      setForm((current) => ({
        ...current,
        documentReferences: loadedConfig.requiredDocuments.map(({ id }) => ({
          documentId: id,
          evidenceReference: "",
        })),
      }));
      try {
        const { user: authenticatedUser } = await apiRequest("auth/me");
        setUser(authenticatedUser);
        setForm((current) => ({
          ...current,
          applicant: { ...current.applicant, email: authenticatedUser.email },
        }));
      } catch (authError) {
        if (authError.status !== 401) throw authError;
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadConfiguration();
  }, []);

  function updateSection(section, key, value) {
    setForm((current) => ({
      ...current,
      [section]: { ...current[section], [key]: value },
    }));
  }

  function updateRevenue(index, key, value) {
    setForm((current) => ({
      ...current,
      revenueStreams: current.revenueStreams.map((stream, streamIndex) =>
        streamIndex === index ? { ...stream, [key]: value } : stream,
      ),
    }));
  }

  function updateSchedule(index, key, value) {
    setForm((current) => ({
      ...current,
      release: {
        ...current.release,
        schedule: current.release.schedule.map((item, itemIndex) =>
          itemIndex === index ? { ...item, [key]: value } : item,
        ),
      },
    }));
  }

  function updateDocumentReference(documentId, evidenceReference) {
    setForm((current) => ({
      ...current,
      documentReferences: current.documentReferences.map((item) =>
        item.documentId === documentId ? { ...item, evidenceReference } : item,
      ),
    }));
  }

  function toggleAcknowledgement(id) {
    setAcknowledgements((selected) =>
      selected.includes(id)
        ? selected.filter((selectedId) => selectedId !== id)
        : [...selected, id],
    );
  }

  async function submitApplication(event) {
    event.preventDefault();
    setError("");
    setValidationErrors([]);
    if (!user) {
      setError("Sign in or create an account before submitting. Your form will remain available.");
      return;
    }
    if (acknowledgements.length !== config.applicationAcknowledgements.length) {
      setError("Select every required acknowledgement after reviewing the full terms.");
      return;
    }
    setSubmitting(true);
    try {
      const { application } = await apiRequest("box-office/applications", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          documentReferences: form.documentReferences.filter(
            ({ evidenceReference }) => evidenceReference.trim(),
          ),
          termsVersion: config.termsVersion,
          acknowledgements,
          submissionId: submissionIdRef.current ??= window.crypto.randomUUID(),
          film: {
            ...form.film,
            producerNames: form.film.producerNames
              .split(";")
              .map((name) => name.trim())
              .filter(Boolean),
            castNames: form.film.castNames
              .split(";")
              .map((name) => name.trim())
              .filter(Boolean),
            productionBudgetRupees: Number(form.film.productionBudgetRupees),
          },
          revenueStreams: form.revenueStreams.map((stream) => ({
            ...stream,
            grossAmount: Number(stream.grossAmount),
            producerShareAmount: Number(stream.producerShareAmount),
            deductionsAmount: Number(stream.deductionsAmount),
          })),
        }),
      });
      submissionIdRef.current = null;
      navigate(`/box-office/applications/${encodeURIComponent(application.id)}`, {
        state: { submittedNow: true },
      });
    } catch (requestError) {
      setError(requestError.message);
      setValidationErrors(requestError.validationErrors ?? []);
      if (requestError.status === 401) setUser(null);
    } finally {
      setSubmitting(false);
    }
  }

  const selectedAll = Boolean(config) &&
    config.applicationAcknowledgements.every(({ id }) => acknowledgements.includes(id));

  return (
    <PageFrame
      onNotice={onNotice}
      onChooseProduct={onChooseProduct}
      menuOpen={menuOpen}
      setMenuOpen={setMenuOpen}
    >
      <main className="coverage-content quote-content box-office-application">
        <div className="quote-page-heading">
          <p className="section-eyebrow">CINESHIELD BOX OFFICE / APPLICATION</p>
          <h1>Film revenue application</h1>
          <p className="coverage-lead">
            Submit complete information for human review. This prototype does
            not calculate cover, a claim benefit or an authoritative premium.
          </p>
        </div>
        {loading && <p className="loading-message">Loading current application terms…</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {validationErrors.length > 0 && (
          <ul className="validation-errors" role="alert">
            {validationErrors.map((message) => <li key={message}>{message}</li>)}
          </ul>
        )}
        {error && !config && (
          <button className="outline-link" type="button" onClick={loadConfiguration}>
            Retry loading application
          </button>
        )}
        {!loading && config && (
          <>
            <section className="quote-terms">
              <p className="section-eyebrow">TERMS VERSION {config.termsVersion}</p>
              <h2>Read before completing the application</h2>
              <p>
                No threshold, trigger, payout formula, deductible, currency
                conversion or policy wording is configured. This is not a
                quote or offer. No payment or policy can be issued here.
              </p>
              <details className="full-terms-disclosure">
                <summary>Review full Box Office terms and prototype limitations</summary>
                {config.terms.map((section) => (
                  <section key={section.heading}>
                    <h3>{section.heading}</h3>
                    <p>{section.text}</p>
                  </section>
                ))}
                <h3>Proposed application documents</h3>
                <ul>
                  {config.requiredDocuments.map((document) => (
                    <li key={document.id}>
                      {document.label}{document.mandatory ? " (required for review)" : " (if applicable)"}
                    </li>
                  ))}
                </ul>
              </details>
            </section>

            {!user ? (
              <section className="quote-terms">
                <h2>Sign in to submit</h2>
                <p>Your entered application details remain in this page while you sign in.</p>
                <AuthPanel onAuthenticated={setUser} />
              </section>
            ) : null}

            <form className="quote-form" onSubmit={submitApplication}>
              <section className="form-section">
                <div className="form-section-heading">
                  <span>01</span>
                  <div><h2>Applicant and film</h2><p>Provide the applicant's legal interest and production information.</p></div>
                </div>
                <div className="form-grid">
                  <label>Applicant name<input required minLength="2" maxLength="120" value={form.applicant.name} onChange={(event) => updateSection("applicant", "name", event.target.value)} /></label>
                  <label>Production company<input required minLength="2" maxLength="160" value={form.applicant.company} onChange={(event) => updateSection("applicant", "company", event.target.value)} /></label>
                  <label>Email address<input required type="email" maxLength="254" value={form.applicant.email} onChange={(event) => updateSection("applicant", "email", event.target.value)} /></label>
                  <label>Phone<input required type="tel" minLength="7" maxLength="24" value={form.applicant.phone} onChange={(event) => updateSection("applicant", "phone", event.target.value)} /></label>
                  <label>Applicant role<input required maxLength="80" placeholder="Producer, rights-holder, authorized representative" value={form.applicant.role} onChange={(event) => updateSection("applicant", "role", event.target.value)} /></label>
                  <label>Film title<input required maxLength="160" value={form.film.title} onChange={(event) => updateSection("film", "title", event.target.value)} /></label>
                  <label>Film type<input required maxLength="80" placeholder="Feature, short, television, other" value={form.film.type} onChange={(event) => updateSection("film", "type", event.target.value)} /></label>
                  <label>Genre<input required maxLength="80" value={form.film.genre} onChange={(event) => updateSection("film", "genre", event.target.value)} /></label>
                  <label>Primary language<input required maxLength="80" value={form.film.language} onChange={(event) => updateSection("film", "language", event.target.value)} /></label>
                  <label>Film production company (optional)<input maxLength="160" autoComplete="organization" value={form.film.productionCompany} onChange={(event) => updateSection("film", "productionCompany", event.target.value)} /></label>
                  <label>Release territory<input required maxLength="120" placeholder="Country or defined market" value={form.film.territory} onChange={(event) => updateSection("film", "territory", event.target.value)} /></label>
                  <label>Production budget (INR)<input required type="number" min="1" step="1" value={form.film.productionBudgetRupees} onChange={(event) => updateSection("film", "productionBudgetRupees", event.target.value)} /></label>
                  <label>Production status<input required maxLength="80" placeholder="Development, principal photography, post-production" value={form.film.productionStatus} onChange={(event) => updateSection("film", "productionStatus", event.target.value)} /></label>
                  <label className="form-field-wide">Applicant's rights or financial interest<textarea required maxLength="800" value={form.film.ownershipInterest} onChange={(event) => updateSection("film", "ownershipInterest", event.target.value)} /></label>
                  <label className="form-field-wide">Financing status and sources<textarea required maxLength="1200" value={form.film.financingSummary} onChange={(event) => updateSection("film", "financingSummary", event.target.value)} /></label>
                  <label>Director name (optional)<input maxLength="120" value={form.film.directorName} onChange={(event) => updateSection("film", "directorName", event.target.value)} /></label>
                  <label>Producer name(s), separated by semicolons<input maxLength="250" placeholder="Up to two names, separated by ;" value={form.film.producerNames} onChange={(event) => updateSection("film", "producerNames", event.target.value)} /></label>
                  <label className="form-field-wide">Key cast name(s), separated by semicolons<input maxLength="380" placeholder="Up to three names, separated by ;" value={form.film.castNames} onChange={(event) => updateSection("film", "castNames", event.target.value)} /></label>
                  <label className="form-field-wide">Optional applicant-supplied track-record context (not a required filmography)<textarea maxLength="1200" value={form.film.priorFilmHistory} onChange={(event) => updateSection("film", "priorFilmHistory", event.target.value)} /></label>
                </div>
              </section>

              <section className="form-section">
                <div className="form-section-heading">
                  <span>02</span>
                  <div><h2>Release schedule</h2><p>Dates are planning data and are not accepted or insured by submission.</p></div>
                </div>
                <div className="form-grid">
                  <label>Proposed theatrical release date<input required type="date" value={form.release.theatricalDate} onChange={(event) => updateSection("release", "theatricalDate", event.target.value)} /></label>
                  <label>Release-date status<select value={form.release.dateCertainty} onChange={(event) => updateSection("release", "dateCertainty", event.target.value)}><option value="tentative">Tentative</option><option value="confirmed">Confirmed</option></select></label>
                  <label>Distributor<input required maxLength="160" value={form.release.distributor} onChange={(event) => updateSection("release", "distributor", event.target.value)} /></label>
                  <label>Release evidence reference (optional)<input maxLength="240" value={form.release.evidenceReference} onChange={(event) => updateSection("release", "evidenceReference", event.target.value)} /></label>
                  <label className="form-field-wide">Other relevant release markets, dates and formats<textarea maxLength="1200" placeholder="Add regional, overseas, OTT or other scheduled release details." value={form.release.scheduleNotes ?? ""} onChange={(event) => updateSection("release", "scheduleNotes", event.target.value)} /></label>
                  <label className="form-field-wide">Collection and revenue history<textarea required maxLength="1600" placeholder="Include relevant prior releases, reporting source, period and currency, or explain why no history is available." value={form.collectionHistory} onChange={(event) => setForm((current) => ({ ...current, collectionHistory: event.target.value }))} /></label>
                </div>
                <h3>Additional release schedule entries</h3>
                <p className="field-help">Add regional, overseas, OTT or other scheduled release dates as applicable.</p>
                <div className="equipment-rows">
                  {form.release.schedule.map((item, index) => (
                    <div className="equipment-row" key={`schedule-${index}`}>
                      <label>Market<input required maxLength="120" value={item.market} onChange={(event) => updateSchedule(index, "market", event.target.value)} /></label>
                      <label>Release date<input required type="date" value={item.date} onChange={(event) => updateSchedule(index, "date", event.target.value)} /></label>
                      <label>Format<input required maxLength="60" placeholder="Theatrical, OTT, satellite, other" value={item.format} onChange={(event) => updateSchedule(index, "format", event.target.value)} /></label>
                      <button className="remove-equipment" type="button" onClick={() => setForm((current) => ({ ...current, release: { ...current.release, schedule: current.release.schedule.filter((_, itemIndex) => itemIndex !== index) } }))}>Remove schedule entry</button>
                    </div>
                  ))}
                </div>
                {form.release.schedule.length < 30 && <button className="add-equipment" type="button" onClick={() => setForm((current) => ({ ...current, release: { ...current.release, schedule: [...current.release.schedule, { market: "", date: "", format: "" }] } }))}>+ Add schedule entry</button>}
                <p className="deductible-notice">
                  The prototype displays documents {config.deadlineRules.documentDaysBeforeRelease} days before release for planning. Premium payment, when a policy is issued, is due {config.billing.premiumDueDaysAfterRelease} calendar days after release.
                </p>
              </section>

              <section className="form-section">
                <div className="form-section-heading">
                  <span>03</span>
                  <div><h2>Revenue rights schedule</h2><p>Enter amounts in each row's currency. Forecasts and conditional amounts remain separate; no entry is verified or accepted.</p></div>
                </div>
                <div className="equipment-rows">
                  {form.revenueStreams.map((stream, index) => (
                    <div className="equipment-row box-office-revenue-row" key={`revenue-${index}`}>
                      <label>Category<select value={stream.category} onChange={(event) => updateRevenue(index, "category", event.target.value)}>{config.revenueCategories.map((category) => <option key={category} value={category}>{category.replaceAll("_", " ")}</option>)}</select></label>
                      <label>Classification<select value={stream.classification} onChange={(event) => updateRevenue(index, "classification", event.target.value)}>{config.revenueClassifications.map((classification) => <option key={classification} value={classification}>{classification}</option>)}</select></label>
                      <label>Currency<select value={stream.currency} onChange={(event) => updateRevenue(index, "currency", event.target.value)}>{config.supportedCurrencies.map((currency) => <option key={currency}>{currency}</option>)}</select></label>
                      <label>Gross amount<input required type="number" min={stream.classification === "forecast" ? "0" : "1"} step="1" value={stream.grossAmount} onChange={(event) => updateRevenue(index, "grossAmount", event.target.value)} /></label>
                      <label>Producer share<input required type="number" min={stream.classification === "forecast" ? "0" : "1"} step="1" value={stream.producerShareAmount} onChange={(event) => updateRevenue(index, "producerShareAmount", event.target.value)} /></label>
                      <label>Declared deductions<input required type="number" min="0" step="1" value={stream.deductionsAmount} onChange={(event) => updateRevenue(index, "deductionsAmount", event.target.value)} /></label>
                      <label>Agreement reference<input required maxLength="120" value={stream.agreementReference} onChange={(event) => updateRevenue(index, "agreementReference", event.target.value)} /></label>
                      <label>Counterparty<input required maxLength="160" value={stream.counterparty} onChange={(event) => updateRevenue(index, "counterparty", event.target.value)} /></label>
                      <label>Rights territory<input required maxLength="120" value={stream.territory} onChange={(event) => updateRevenue(index, "territory", event.target.value)} /></label>
                      <label className="form-field-wide">Supporting evidence reference (optional)<input maxLength="240" value={stream.evidenceReference} onChange={(event) => updateRevenue(index, "evidenceReference", event.target.value)} /></label>
                      {form.revenueStreams.length > 1 && <button className="remove-equipment" type="button" onClick={() => setForm((current) => ({ ...current, revenueStreams: current.revenueStreams.filter((_, streamIndex) => streamIndex !== index) }))}>Remove revenue entry</button>}
                    </div>
                  ))}
                </div>
                {form.revenueStreams.length < 30 && <button className="add-equipment" type="button" onClick={() => setForm((current) => ({ ...current, revenueStreams: [...current.revenueStreams, newRevenueStream()] }))}>+ Add revenue stream</button>}
                <p className="deductible-notice">The server validates declared share and deductions. Only contracted INR entries contribute to the self-declared subtotal; this is not a verified eligible-revenue benchmark. Currency conversion is not configured.</p>
              </section>

              <section className="form-section">
                <div className="form-section-heading">
                  <span>04</span>
                  <div><h2>Supporting document checklist</h2><p>Provide an internal reference only. This prototype does not accept or store document files.</p></div>
                </div>
                <div className="form-grid">
                  {config.requiredDocuments.map((document) => (
                    <label key={document.id}>{document.label}{document.mandatory ? " *" : " (if applicable)"}<input maxLength="240" placeholder="Reference for reviewer (not a file upload)" value={form.documentReferences.find((item) => item.documentId === document.id)?.evidenceReference ?? ""} onChange={(event) => updateDocumentReference(document.id, event.target.value)} /></label>
                  ))}
                </div>
                <p className="field-help">Submitted references remain marked unverified until an authorized human reviewer records an evidence-based decision.</p>
              </section>

              <section className="form-section">
                <div className="form-section-heading">
                  <span>05</span>
                  <div><h2>Terms and explicit consent</h2><p>Each acknowledgement is optional until you deliberately select it; none is preselected.</p></div>
                </div>
                <details className="full-terms-disclosure">
                  <summary>Review full terms and conditions before consenting</summary>
                  {config.terms.map((section) => <section key={section.heading}><h3>{section.heading}</h3><p>{section.text}</p></section>)}
                </details>
                <div className="consent-options">
                  {config.applicationAcknowledgements.map(({ id, label }) => (
                    <label className="checkbox-option" key={id}>
                      <input type="checkbox" checked={acknowledgements.includes(id)} onChange={() => toggleAcknowledgement(id)} />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
                {!selectedAll && <p className="field-help" role="status">All required acknowledgements must be selected before submission.</p>}
                <p className="deductible-notice">No marketing consent is collected or required. Application submission is not policy issuance, a payment request, or a claim decision.</p>
              </section>

              <div className="quote-form-actions">
                <button className="detail-button" type="submit" disabled={submitting || !selectedAll || loading}>
                  {submitting ? "Submitting application…" : "Submit Box Office application"}
                </button>
              </div>
            </form>
          </>
        )}
      </main>
    </PageFrame>
  );
}

function AuthPanel({ onAuthenticated, initialMode = "login" }) {
  const { setUser } = useContext(AuthContext);
  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { user } = await apiRequest(
        `auth/${mode === "register" ? "register" : "login"}`,
        {
          method: "POST",
          body: JSON.stringify({ email, password }),
        },
      );
      setUser(user);
      onAuthenticated(user);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-panel" aria-labelledby="auth-panel-title">
      <div className="auth-panel-heading">
        <p className="section-eyebrow">ACCOUNT REQUIRED FOR SAVED QUOTES</p>
        <h2 id="auth-panel-title">
          {mode === "register" ? "Create your account" : "Sign in to continue"}
        </h2>
        <p>
          Quote details are private to your account. We do not log quote or
          equipment information.
        </p>
      </div>
      <form className="auth-form" onSubmit={submit}>
        <label>
          Email address
          <input
            type="email"
            autoComplete="email"
            maxLength="254"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            minLength={mode === "register" ? 12 : undefined}
            maxLength="200"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {mode === "register" && (
            <span className="field-help">Use at least 12 characters.</span>
          )}
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="detail-button" type="submit" disabled={busy}>
          {busy ? "Please wait…" : mode === "register" ? "Create account" : "Sign in"}
        </button>
      </form>
      <button
        className="auth-mode-toggle"
        type="button"
        onClick={() => {
          setError("");
          setMode((current) => current === "register" ? "login" : "register");
        }}
      >
        {mode === "register"
          ? "Already have an account? Sign in"
          : "New to CineShield? Create an account"}
      </button>
    </section>
  );
}

function LoginPage({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState(null);
  const initialMode = location.pathname === "/register" ? "register" : "login";

  useEffect(() => {
    apiRequest("auth/me")
      .then(({ user: currentUser }) => setUser(currentUser))
      .catch((error) => {
        if (error.status !== 401) setUser({ error: error.message });
      });
  }, []);

  return (
    <PageFrame
      onNotice={onNotice}
      onChooseProduct={onChooseProduct}
      menuOpen={menuOpen}
      setMenuOpen={setMenuOpen}
    >
      <main className="coverage-content account-content">
        <div className="quote-page-heading">
          <p className="section-eyebrow">CINESHIELD ACCOUNT</p>
          <h1>{initialMode === "register" ? "Create your account" : "Sign in"}</h1>
          <p className="coverage-lead">
            Sign in or create an account to submit and privately view quote
            requests.
          </p>
        </div>
        {user?.id ? (
          <section className="auth-panel signed-in-panel">
            <h2>Signed in as {user.email}</h2>
            <Link className="detail-button" to="/dashboard">Open my dashboard</Link>
          </section>
        ) : user?.error ? (
          <p className="form-error" role="alert">{user.error}</p>
        ) : (
          <AuthPanel
            initialMode={initialMode}
            onAuthenticated={(authenticatedUser) => {
              setUser(authenticatedUser);
              const from = location.state?.from;
              const destination =
                typeof from === "object" &&
                typeof from.pathname === "string" &&
                from.pathname.startsWith("/") &&
                !from.pathname.startsWith("//") &&
                !from.pathname.startsWith("/reviewer/")
                  ? { pathname: from.pathname, search: from.search ?? "", hash: from.hash ?? "" }
                  : "/dashboard";
              navigate(destination, { replace: true });
            }}
          />
        )}
        <p className="reviewer-auth-secondary">Reviewer? <Link className="reviewer-auth-link" to="/reviewer/login">Sign in to the reviewer portal</Link></p>
      </main>
    </PageFrame>
  );
}

function emptyEquipment() {
  return {
    description: "",
    ownership: "owned",
    declaredValueRupees: "",
    serialNumber: "",
    locationSecurity: "",
  };
}

function initialQuoteValues(planSlug, plan = null) {
  const now = new Date();
  const dateAtOffset = (offset) => {
    const date = new Date(now);
    date.setDate(date.getDate() + offset);
    return date.toISOString().slice(0, 10);
  };
  return {
    planSlug,
    applicantName: "",
    applicantEmail: "",
    applicantPhone: "",
    productionTitle: "",
    productionCompany: "",
    productionBudgetRupees: "",
    productionStartDate: dateAtOffset(14),
    productionEndDate: dateAtOffset(44),
    productionType: "feature_film",
    shootingLocation: "",
    locationRisk: "standard_location",
    activities: ["standard_filming"],
    equipmentInventory: [emptyEquipment()],
    securityLevel: "documented_controls",
    securitySummary: "",
    priorLossHistory: "none",
    priorLossDetails: "",
    requestedEquipmentLimitRupees: plan ? String(plan.equipmentLimitRupees) : "",
    requestedExtraExpenseLimitRupees: plan ? String(plan.extraExpenseLimitRupees) : "",
  };
}

function quotePayload(values) {
  return {
    ...values,
    productionBudgetRupees: Number(values.productionBudgetRupees),
    requestedEquipmentLimitRupees: Number(values.requestedEquipmentLimitRupees),
    requestedExtraExpenseLimitRupees: Number(values.requestedExtraExpenseLimitRupees),
    equipmentInventory: values.equipmentInventory.map((item) => ({
      ...item,
      declaredValueRupees: Number(item.declaredValueRupees),
    })),
  };
}

function formatFactorName(name) {
  return name
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function normalizeQuoteConfig(config) {
  const ratingKeys = [
    "productionTypeFactors",
    "locationFactors",
    "activityFactors",
    "securityFactors",
    "lossHistoryFactors",
  ];
  if (
    !config ||
    !Array.isArray(config.plans) ||
    !config.plans.length ||
    config.plans.some(
      (plan) =>
        !plan.slug ||
        !plan.name ||
        !Number.isSafeInteger(plan.equipmentLimitRupees) ||
        !Number.isSafeInteger(plan.extraExpenseLimitRupees),
    ) ||
    !Number.isSafeInteger(config.deductibles?.equipmentRupees) ||
    !Number.isSafeInteger(config.deductibles?.extraExpenseRupees) ||
    !config.rating ||
    ratingKeys.some(
      (key) =>
        !config.rating[key] ||
        typeof config.rating[key] !== "object" ||
        Object.keys(config.rating[key]).length === 0,
    ) ||
    !config.termsVersion ||
    !Array.isArray(config.requiredAcknowledgements) ||
    !config.requiredAcknowledgements.length ||
    typeof config.coveredSummary !== "string" ||
    typeof config.exclusionsSummary !== "string" ||
    !config.deductibleExample ||
    !Number.isSafeInteger(
      config.deductibleExample.eligiblePaymentBeforeOtherAdjustmentsRupees,
    )
  ) {
    throw new Error("The coverage configuration is incomplete. Please retry.");
  }
  if (
    config.termsVersion !== termsVersion ||
    requiredAcknowledgements.some(
      ({ id }) =>
        !config.requiredAcknowledgements.some(
          (configuredAcknowledgement) => configuredAcknowledgement.id === id,
        ),
    )
  ) {
    throw new Error(
      "The quote service has an outdated terms version. Refresh the service and retry before continuing.",
    );
  }
  const extraExpenseTerms =
    config.extraExpenseTerms ?? productionExtraExpenseTerms;
  return {
    ...config,
    extraExpenseTerms: {
      waitingPeriodDays: extraExpenseTerms.waitingPeriodDays ?? null,
      sublimits: Array.isArray(extraExpenseTerms.sublimits)
        ? extraExpenseTerms.sublimits
        : [],
    },
    potentialExclusions: Array.isArray(config.potentialExclusions)
      ? config.potentialExclusions
      : productionPotentialExclusions,
  };
}

function QuotePage({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const location = useLocation();
  const requestedPlan = new URLSearchParams(location.search).get("plan");
  const startingPlan = productionPlans.some((plan) => plan.slug === requestedPlan)
    ? requestedPlan
    : productionPlans[0].slug;
  const [config, setConfig] = useState(null);
  const [configError, setConfigError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [user, setUser] = useState(null);
  const [values, setValues] = useState(() =>
    initialQuoteValues(
      startingPlan,
      productionPlans.find((plan) => plan.slug === startingPlan),
    ),
  );
  const [estimate, setEstimate] = useState(null);
  const [estimateSnapshot, setEstimateSnapshot] = useState("");
  const [acknowledgements, setAcknowledgements] = useState([]);
  const [validationErrors, setValidationErrors] = useState([]);
  const [requestError, setRequestError] = useState("");
  const [busy, setBusy] = useState(false);
  const [submittedQuote, setSubmittedQuote] = useState(null);
  const submissionIdRef = useRef("");
  const quoteFormRef = useRef(null);

  useEffect(() => {
    let active = true;
    setConfig(null);
    setConfigError("");
    Promise.all([
      apiRequest("production/config"),
      apiRequest("auth/me").catch((error) => {
        if (error.status === 401) return { user: null };
        throw error;
      }),
    ])
      .then(([currentConfig, session]) => {
        if (!active) return;
        const normalizedConfig = normalizeQuoteConfig(currentConfig);
        setConfig(normalizedConfig);
        setUser(session.user);
        setValues((current) => {
          const plan = normalizedConfig.plans.find(
            (candidate) => candidate.slug === current.planSlug,
          ) ?? normalizedConfig.plans[0];
          return {
            ...current,
            planSlug: plan.slug,
            applicantEmail: current.applicantEmail || session.user?.email || "",
            requestedEquipmentLimitRupees:
              current.requestedEquipmentLimitRupees || String(plan.equipmentLimitRupees),
            requestedExtraExpenseLimitRupees:
              current.requestedExtraExpenseLimitRupees || String(plan.extraExpenseLimitRupees),
          };
        });
      })
      .catch((error) => {
        if (active) setConfigError(error.message);
      });
    return () => {
      active = false;
    };
  }, [loadAttempt]);

  useEffect(() => {
    if (!config) return;
    const queryPlan = new URLSearchParams(location.search).get("plan");
    const selectedPlan = config.plans.find((plan) => plan.slug === queryPlan) ??
      config.plans.find((plan) => plan.slug === "production-basic") ??
      config.plans[0];
    setValues((current) =>
      current.planSlug === selectedPlan.slug
        ? current
        : {
            ...current,
            planSlug: selectedPlan.slug,
            requestedEquipmentLimitRupees: String(selectedPlan.equipmentLimitRupees),
            requestedExtraExpenseLimitRupees: String(selectedPlan.extraExpenseLimitRupees),
          },
    );
  }, [config, location.search]);

  function updateValue(field, value) {
    setEstimate(null);
    setEstimateSnapshot("");
    setAcknowledgements([]);
    submissionIdRef.current = "";
    setValidationErrors([]);
    setRequestError("");
    setValues((current) => {
      const next = { ...current, [field]: value };
      if (field === "planSlug") {
        const selectedPlan = config?.plans.find((plan) => plan.slug === value);
        if (selectedPlan) {
          const currentEquipment = Number(current.requestedEquipmentLimitRupees);
          const currentExtra = Number(current.requestedExtraExpenseLimitRupees);
          next.requestedEquipmentLimitRupees =
            currentEquipment > selectedPlan.equipmentLimitRupees
              ? String(selectedPlan.equipmentLimitRupees)
              : current.requestedEquipmentLimitRupees;
          next.requestedExtraExpenseLimitRupees =
            currentExtra > selectedPlan.extraExpenseLimitRupees
              ? String(selectedPlan.extraExpenseLimitRupees)
              : current.requestedExtraExpenseLimitRupees;
        }
      }
      return next;
    });
  }

  function updateEquipment(index, field, value) {
    const equipmentInventory = values.equipmentInventory.map((item, itemIndex) =>
      itemIndex === index ? { ...item, [field]: value } : item,
    );
    updateValue("equipmentInventory", equipmentInventory);
  }

  function toggleActivity(activity) {
    const activities = values.activities.includes(activity)
      ? values.activities.filter((item) => item !== activity)
      : [...values.activities, activity];
    updateValue("activities", activities);
  }

  async function calculateEstimate(event) {
    event.preventDefault();
    setRequestError("");
    setValidationErrors([]);
    setEstimate(null);
    setBusy(true);
    const payload = quotePayload(values);
    try {
      const result = await apiRequest("quotes/estimate", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setEstimate(result);
      setEstimateSnapshot(JSON.stringify(payload));
    } catch (error) {
      setRequestError(error.message);
      setValidationErrors(error.validationErrors);
    } finally {
      setBusy(false);
    }
  }

  async function submitQuote() {
    setRequestError("");
    setValidationErrors([]);
    const requiredIds = config.requiredAcknowledgements.map(({ id }) => id);
    if (!estimateIsCurrent) {
      setRequestError("Calculate a current estimate before submitting this application.");
      return;
    }
    if (quoteFormRef.current && !quoteFormRef.current.reportValidity()) return;
    if (!requiredIds.every((id) => acknowledgements.includes(id))) {
      setRequestError("Review and accept each required acknowledgement before submitting.");
      return;
    }
    setBusy(true);
    try {
      const { quote } = await apiRequest("quotes", {
        method: "POST",
        body: JSON.stringify({
          ...quotePayload(values),
          termsVersion: config.termsVersion,
          acknowledgements,
          submissionId: submissionIdRef.current || (
            submissionIdRef.current = crypto.randomUUID()
          ),
        }),
      });
      setSubmittedQuote(quote);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      setRequestError(error.message);
      setValidationErrors(error.validationErrors);
    } finally {
      setBusy(false);
    }
  }

  function handleAuthenticated(authenticatedUser) {
    setUser(authenticatedUser);
    setValues((current) => ({
      ...current,
      applicantEmail: current.applicantEmail || authenticatedUser.email,
    }));
  }

  const activePayload = quotePayload(values);
  const estimateIsCurrent =
    estimate !== null && estimateSnapshot === JSON.stringify(activePayload);
  const selectedPlan = config?.plans.find(
    (plan) => plan.slug === values.planSlug,
  );
  const planSelectionNotice =
    requestedPlan && !productionPlans.some((plan) => plan.slug === requestedPlan)
      ? `The plan in this link (“${requestedPlan}”) is not recognized. Basic is shown as a fallback; choose the plan you intended before continuing.`
      : !requestedPlan
        ? "No plan was specified in the link. Basic is shown; select another plan if needed."
        : "";

  return (
    <PageFrame
      onNotice={onNotice}
      onChooseProduct={onChooseProduct}
      menuOpen={menuOpen}
      setMenuOpen={setMenuOpen}
    >
      <main className="coverage-content quote-content">
        {submittedQuote ? (
          <QuoteConfirmation quote={submittedQuote} />
        ) : (
          <>
            <div className="quote-page-heading">
              <p className="section-eyebrow">CINESHIELD PRODUCTION</p>
              <h1>Request a production quote</h1>
              <p className="coverage-lead">
                Complete the application for{" "}
                <strong>{selectedPlan?.name ?? "your selected Production plan"}</strong>.
                The estimate is calculated by the server and is not an offer
                or approval.
              </p>
            </div>
            {planSelectionNotice && (
              <p className="form-notice" role="status">{planSelectionNotice}</p>
            )}
            {configError && <p className="form-error" role="alert">{configError}</p>}
            {!config && !configError && (
              <p className="loading-message" role="status">Loading coverage configuration…</p>
            )}
            {configError && (
              <button
                className="detail-button"
                type="button"
                onClick={() => setLoadAttempt((attempt) => attempt + 1)}
              >
                Retry loading application
              </button>
            )}
            {config && (
              <>
                <QuoteTerms config={config} planSlug={values.planSlug} />
                <form ref={quoteFormRef} className="quote-form" onSubmit={calculateEstimate}>
                  <section className="form-section">
                    <div className="form-section-heading">
                      <span>01</span>
                      <div>
                        <h2>Applicant and contact details</h2>
                        <p>Contact details are used for this quote application only.</p>
                      </div>
                    </div>
                    <div className="form-grid">
                      <label>
                        Applicant / contact name
                        <input required minLength="2" maxLength="120" autoComplete="name" value={values.applicantName} onChange={(event) => updateValue("applicantName", event.target.value)} />
                      </label>
                      <label>
                        Email address
                        <input type="email" required maxLength="254" autoComplete="email" value={values.applicantEmail} onChange={(event) => updateValue("applicantEmail", event.target.value)} />
                      </label>
                      <label>
                        Phone number
                        <input type="tel" required minLength="7" maxLength="24" autoComplete="tel" pattern="[+()0-9 .-]{7,24}" value={values.applicantPhone} onChange={(event) => updateValue("applicantPhone", event.target.value)} />
                      </label>
                      <label>
                        Production company or organization
                        <input required minLength="2" maxLength="120" autoComplete="organization" value={values.productionCompany} onChange={(event) => updateValue("productionCompany", event.target.value)} />
                      </label>
                    </div>
                  </section>

                  <section className="form-section">
                    <div className="form-section-heading">
                      <span>02</span>
                      <div>
                        <h2>Production details</h2>
                        <p>Tell us what is being filmed and when.</p>
                      </div>
                    </div>
                    <div className="form-grid">
                      <label>
                        Production title
                        <input required minLength="2" maxLength="120" value={values.productionTitle} onChange={(event) => updateValue("productionTitle", event.target.value)} />
                      </label>
                      <label>
                        Production budget (INR)
                        <input type="number" min="1" max="9007199254740991" step="1" required value={values.productionBudgetRupees} onChange={(event) => updateValue("productionBudgetRupees", event.target.value)} />
                      </label>
                      <label>
                        Production type
                        <select value={values.productionType} onChange={(event) => updateValue("productionType", event.target.value)}>
                          {Object.keys(config.rating.productionTypeFactors).map((key) => <option key={key} value={key}>{formatFactorName(key)}</option>)}
                        </select>
                      </label>
                      <label>
                        Production start date
                        <input type="date" min={new Date().toISOString().slice(0, 10)} required value={values.productionStartDate} onChange={(event) => updateValue("productionStartDate", event.target.value)} />
                      </label>
                      <label>
                        Production end date
                        <input type="date" min={values.productionStartDate} required value={values.productionEndDate} onChange={(event) => updateValue("productionEndDate", event.target.value)} />
                      </label>
                      <label className="form-field-wide">
                        Shooting locations
                        <input required minLength="2" maxLength="200" value={values.shootingLocation} placeholder="City, studio, region or planned locations" onChange={(event) => updateValue("shootingLocation", event.target.value)} />
                      </label>
                      <label>
                        Location risk category
                        <select value={values.locationRisk} onChange={(event) => updateValue("locationRisk", event.target.value)}>
                          {Object.keys(config.rating.locationFactors).map((key) => <option key={key} value={key}>{formatFactorName(key)}</option>)}
                        </select>
                      </label>
                    </div>
                    <fieldset className="activity-fieldset">
                      <legend>Filming activities</legend>
                      <p>Select all activities planned for this production.</p>
                      <div className="activity-options">
                        {Object.keys(config.rating.activityFactors).map((activity) => (
                          <label key={activity} className="checkbox-option">
                            <input type="checkbox" checked={values.activities.includes(activity)} onChange={() => toggleActivity(activity)} />
                            <span>{formatFactorName(activity)}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  </section>

                  <section className="form-section">
                    <div className="form-section-heading">
                      <span>02</span>
                      <div>
                        <h2>Equipment schedule</h2>
                        <p>Include eligible items and their declared values.</p>
                      </div>
                    </div>
                    <div className="equipment-rows">
                      {values.equipmentInventory.map((item, index) => (
                        <div className="equipment-row" key={index}>
                          <label>
                            Item description
                            <input required minLength="2" maxLength="120" value={item.description} onChange={(event) => updateEquipment(index, "description", event.target.value)} />
                          </label>
                          <label>
                            Ownership
                            <select value={item.ownership} onChange={(event) => updateEquipment(index, "ownership", event.target.value)}>
                              <option value="owned">Owned</option>
                              <option value="rented">Rented</option>
                              <option value="responsible">Otherwise financially responsible</option>
                            </select>
                          </label>
                          <label>
                            Declared value (INR)
                            <input type="number" required min="1" max="9007199254740991" step="1" value={item.declaredValueRupees} onChange={(event) => updateEquipment(index, "declaredValueRupees", event.target.value)} />
                          </label>
                          <label>
                            Serial / inventory reference (optional)
                            <input maxLength="100" value={item.serialNumber} onChange={(event) => updateEquipment(index, "serialNumber", event.target.value)} />
                          </label>
                          <label>
                            Item location / security (optional)
                            <input maxLength="300" value={item.locationSecurity} onChange={(event) => updateEquipment(index, "locationSecurity", event.target.value)} />
                          </label>
                          {values.equipmentInventory.length > 1 && (
                            <button className="remove-equipment" type="button" onClick={() => updateValue("equipmentInventory", values.equipmentInventory.filter((_, itemIndex) => itemIndex !== index))}>
                              Remove
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    {values.equipmentInventory.length < 50 && (
                      <button className="add-equipment" type="button" onClick={() => updateValue("equipmentInventory", [...values.equipmentInventory, emptyEquipment()])}>
                        + Add equipment item
                      </button>
                    )}
                      <p className="declared-total">
                        Total declared equipment value:{" "}
                        <strong>
                          {formatINR(values.equipmentInventory.reduce(
                            (total, item) => total + (Number(item.declaredValueRupees) || 0),
                            0,
                          ))}
                        </strong>
                      </p>
                      <p className="field-help">
                        Enter the item's category/description, declared value,
                        ownership or financial responsibility, and any available
                        inventory reference and location/security detail. Listing
                        an item does not mean it has been accepted for coverage.
                      </p>
                  </section>

                  <section className="form-section">
                      <div className="form-section-heading">
                        <span>04</span>
                      <div>
                        <h2>Limits and risk information</h2>
                        <p>Limits are maximums, not guaranteed claim payments.</p>
                      </div>
                    </div>
                    <div className="form-grid">
                      <label>
                        Production plan
                        <select value={values.planSlug} onChange={(event) => updateValue("planSlug", event.target.value)}>
                          {config.plans.map((plan) => (
                            <option key={plan.slug} value={plan.slug}>
                              {plan.name} — up to {formatINR(plan.equipmentLimitRupees)} equipment / {formatINR(plan.extraExpenseLimitRupees)} extra expenses
                            </option>
                          ))}
                        </select>
                        <span className="field-help">
                          Selected plan limits: equipment{" "}
                          {formatINR(config.plans.find((plan) => plan.slug === values.planSlug)?.equipmentLimitRupees ?? 0)};
                          {" "}extra expenses{" "}
                          {formatINR(config.plans.find((plan) => plan.slug === values.planSlug)?.extraExpenseLimitRupees ?? 0)}.
                        </span>
                      </label>
                      <label>
                        Requested equipment sum insured (INR)
                        <input type="number" required min={values.equipmentInventory.reduce((total, item) => total + (Number(item.declaredValueRupees) || 0), 0)} max={config.plans.find((plan) => plan.slug === values.planSlug)?.equipmentLimitRupees} step="1" value={values.requestedEquipmentLimitRupees} onChange={(event) => updateValue("requestedEquipmentLimitRupees", event.target.value)} />
                        <span className="field-help">
                          Configured equipment deductible:{" "}
                          {formatINR(config.deductibles.equipmentRupees)}.
                        </span>
                      </label>
                      <label>
                        Requested extra-expense limit (INR)
                        <input type="number" required min="0" max={config.plans.find((plan) => plan.slug === values.planSlug)?.extraExpenseLimitRupees} step="1" value={values.requestedExtraExpenseLimitRupees} onChange={(event) => updateValue("requestedExtraExpenseLimitRupees", event.target.value)} />
                        <span className="field-help">
                          Configured extra-expense deductible:{" "}
                          {formatINR(config.deductibles.extraExpenseRupees)}.
                        </span>
                      </label>
                      <label>
                        Security arrangement
                        <select value={values.securityLevel} onChange={(event) => updateValue("securityLevel", event.target.value)}>
                          <option value="documented_controls">Documented security controls</option>
                          <option value="limited_controls">Limited controls</option>
                        </select>
                      </label>
                      <label className="form-field-wide">
                        Security and storage information
                        <textarea required minLength="10" maxLength="1000" rows="3" value={values.securitySummary} onChange={(event) => updateValue("securitySummary", event.target.value)} placeholder="Describe storage, access control, transport, or inventory tracking." />
                      </label>
                      <label>
                        Prior loss information
                        <select value={values.priorLossHistory} onChange={(event) => updateValue("priorLossHistory", event.target.value)}>
                          <option value="none">No known prior or pending losses</option>
                          <option value="previous_claims">Previous claims or losses</option>
                          <option value="pending_claims">Pending claim or loss</option>
                          <option value="prefer_not_to_say">Prefer not to say</option>
                        </select>
                      </label>
                      {["previous_claims", "pending_claims"].includes(values.priorLossHistory) && (
                        <label className="form-field-wide">
                          Brief loss details
                          <textarea required minLength="5" maxLength="1000" rows="3" value={values.priorLossDetails} onChange={(event) => updateValue("priorLossDetails", event.target.value)} placeholder="Briefly describe the reported event and current status." />
                        </label>
                      )}
                    </div>
                    <p className="deductible-notice">
                      Deductibles shown before you request an estimate:{" "}
                      <strong>Equipment {formatINR(config.deductibles.equipmentRupees)}</strong>;
                      <strong> extra expenses {formatINR(config.deductibles.extraExpenseRupees)}</strong>.
                      These are illustrative defaults subject to product configuration and underwriting.
                    </p>
                  </section>

                  {requestError && <p className="form-error" role="alert">{requestError}</p>}
                  {validationErrors.length > 0 && (
                    <ul className="validation-errors" aria-label="Information to correct">
                      {validationErrors.map((error) => <li key={error}>{error}</li>)}
                    </ul>
                  )}
                  <div className="quote-form-actions">
                    <button className="detail-button" type="submit" disabled={busy}>
                      {busy ? "Calculating…" : "Calculate premium estimate"}
                    </button>
                  </div>
                </form>
                {estimateIsCurrent && (
                  <PremiumEstimate
                    result={estimate}
                    config={config}
                    acknowledgements={acknowledgements}
                    setAcknowledgements={setAcknowledgements}
                    user={user}
                    onAuthenticated={handleAuthenticated}
                    onSubmit={submitQuote}
                    busy={busy}
                    onSignOut={async () => {
                      await apiRequest("auth/logout", { method: "POST" });
                      setUser(null);
                    }}
                  />
                )}
              </>
            )}
          </>
        )}
      </main>
    </PageFrame>
  );
}

function QuoteTerms({ config, planSlug }) {
  const plan = config.plans.find((candidate) => candidate.slug === planSlug);
  return (
    <section className="quote-terms">
      <p className="section-eyebrow">ILLUSTRATIVE PROTOTYPE TERM · {config.termsVersion}</p>
      <h2>Review coverage and declarations</h2>
      <p>
        Selected plan: <strong>{plan?.name}</strong>. Review the{" "}
        <Link to={`/coverage/${planSlug}`}>full terms, limitations and exclusions</Link>
        {" "}before estimating or submitting.
      </p>
      <p>{config.coveredSummary}</p>
      <p>{config.exclusionsSummary}</p>
      <p>
        Configured coverage limits for this plan: equipment{" "}
        <strong>{formatINR(plan?.equipmentLimitRupees ?? 0)}</strong> and
        eligible extra expenses{" "}
        <strong>{formatINR(plan?.extraExpenseLimitRupees ?? 0)}</strong>.
        These are maximums, not guaranteed payouts. Payment depends on accepted
        cover, assessed eligible loss, valuation, applicable deductible,
        exclusions and other policy terms.
      </p>
      <p className="quote-terms-deductible">
        <strong>Illustrative deductibles:</strong> Equipment{" "}
        {formatINR(config.deductibles.equipmentRupees)}; extra expenses{" "}
        {formatINR(config.deductibles.extraExpenseRupees)}. These are shown
        before submission and remain subject to insurer-approved terms.
      </p>
      <p>
        {config.extraExpenseTerms.waitingPeriodDays === null
          ? "No extra-expense waiting period is configured; it requires insurer confirmation. "
          : `Configured extra-expense waiting period: ${config.extraExpenseTerms.waitingPeriodDays} days. `}
        {config.extraExpenseTerms.sublimits.length === 0
          ? "Extra-expense sublimits are not configured and require insurer confirmation. "
          : `Configured extra-expense sublimits: ${config.extraExpenseTerms.sublimits.join(", ")}. `}
        Terms version acknowledged on submission:{" "}
        <strong>{config.termsVersion}</strong>.
      </p>
      <details className="full-terms-disclosure">
        <summary>Review policy terms and conditions</summary>
        <div className="terms-disclosure-content">
          <h3>Coverage and potential exclusions</h3>
          <p>{config.coveredSummary}</p>
          <ul className="detail-bullets">
            {config.potentialExclusions.map((exclusion) => (
              <li key={exclusion}>{exclusion}</li>
            ))}
          </ul>
          <h3>Eligibility, responsibilities and changes</h3>
          <p>
            The applicant must provide complete production, contact and
            equipment details. Equipment, locations, dates and security
            conditions must be declared and accepted; underwriting review and
            insurer acceptance are required. Keep inventories and evidence,
            follow accepted security arrangements, and notify the insurer of
            material changes before proceeding. A listed item is not
            automatically accepted.
          </p>
          <h3>Claims, violations and assessment</h3>
          <p>
            Promptly notify the insurer through the channel and within the
            period eventually specified. Provide the quote/policy reference,
            incident details, inventories, invoices, photographs, incident
            reports and eligible expense records as applicable. The insurer
            checks dates, declarations, evidence, coverage triggers,
            exclusions and deductibles; further information or investigation
            may be requested and an authorized human reviewer records the
            decision.
          </p>
          <p>
            Incorrect information may require clarification or further
            underwriting; material misrepresentation, undeclared equipment,
            failure to meet a relevant security or notification condition,
            excluded causes, false evidence and premium non-payment can have
            consequences only as permitted by the final wording and applicable
            law. A correctable error does not automatically void an entire
            policy. Suspected fraud requires investigation and human review;
            automated flags alone do not decide a claim.
          </p>
          <h3>Policy period, cancellation and prototype status</h3>
          <p>
            No policy period begins when a quote is submitted. Any future
            commencement, cancellation, change, termination or premium
            provisions must be stated in approved policy wording. Submitting
            an application is not policy issuance, coverage confirmation or a
            guarantee of claim payment. These are academic prototype terms
            pending insurer, actuarial, legal and regulatory approval; no
            legal penalties are asserted here.
          </p>
        </div>
      </details>
    </section>
  );
}

function PremiumEstimate({
  result,
  config,
  acknowledgements,
  setAcknowledgements,
  user,
  onAuthenticated,
  onSubmit,
  busy,
  onSignOut,
}) {
  const estimate = result.premiumEstimate;
  return (
    <section className="premium-estimate" aria-labelledby="estimate-title">
      <div className="estimate-heading">
        <div>
          <p className="section-eyebrow">SERVER-CALCULATED PROTOTYPE</p>
          <h2 id="estimate-title">Illustrative premium estimate</h2>
        </div>
        <strong className="estimate-total">
          {formatINR(estimate.estimatedPremiumRupees)}
        </strong>
      </div>
      <p className="estimate-disclaimer">{estimate.estimateDisclaimer}</p>
      <div className="estimate-items">
        <div><span>Equipment: {formatINR(estimate.equipmentLimitRupees)} × {(estimate.equipmentRatePer30Days * 100).toFixed(2)}% per 30 days</span><strong>{formatINR(estimate.equipmentBasePremiumRupees)}</strong></div>
        <div><span>Extra expenses: {formatINR(estimate.extraExpenseLimitRupees)} × {(estimate.extraExpenseRatePer30Days * 100).toFixed(2)}% per 30 days</span><strong>{formatINR(estimate.extraExpenseBasePremiumRupees)}</strong></div>
        <div><span>Production duration</span><strong>{estimate.durationDays} days (×{estimate.durationFactor})</strong></div>
        {estimate.factors.map((factor) => (
          <div key={factor.key}>
            <span>{factor.label}{factor.ratio ? ` (${factor.ratio} equipment/budget)` : ""}</span>
            <strong>×{factor.multiplier.toFixed(2)}</strong>
          </div>
        ))}
        <div className="estimate-total-row"><span>Combined risk factor</span><strong>×{estimate.combinedRiskFactor.toFixed(3)}</strong></div>
      </div>
      <p className="rating-assumption-note">{config.rating.description}</p>
      {result.underwritingReasons.length > 0 && (
        <div className="underwriting-review">
          <h3>Manual underwriting review flags</h3>
          <ul>{result.underwritingReasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </div>
      )}
      <div className="quote-deductible-example">
        <h3>Hypothetical equipment claim example</h3>
        <p>
          Covered assessed damage {formatINR(config.deductibleExample.coveredAssessedEquipmentDamageRupees)}
          {" − "}one illustrative deductible {formatINR(config.deductibleExample.deductibleRupees)}
          {" = "}<strong>{formatINR(config.deductibleExample.eligiblePaymentBeforeOtherAdjustmentsRupees)}</strong>
          {" "}before other applicable adjustments.
        </p>
        <small>{config.deductibleExample.note}</small>
      </div>
      <section className="consent-section" aria-labelledby="consent-title">
        <p className="section-eyebrow">REVIEW BEFORE CONSENT</p>
        <h3 id="consent-title">Before you submit</h3>
        <p>
          Check every item only after reviewing the selected plan's terms above.
          These acknowledgements are required to submit; there is no marketing
          consent.
        </p>
        <fieldset className="consent-options">
          <legend>Required acknowledgements</legend>
          {config.requiredAcknowledgements.map(({ id, label }) => (
            <label className="consent-option" key={id}>
              <input
                type="checkbox"
                checked={acknowledgements.includes(id)}
                onChange={(event) => {
                  setAcknowledgements((current) =>
                    event.target.checked
                      ? [...current, id]
                      : current.filter((value) => value !== id),
                  );
                }}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
      </section>
      {user ? (
        <div className="quote-submit-block">
          <p>
            Submitting saves this request as <strong>Submitted for Review</strong>.
            It is not an issued policy and still requires human underwriting.
          </p>
          <p className="signed-in-email">Signed in as {user.email}</p>
          <div className="quote-submit-actions">
            <button
              className="detail-button"
              type="button"
              onClick={onSubmit}
              disabled={
                busy ||
                !config.requiredAcknowledgements.every(({ id }) =>
                  acknowledgements.includes(id),
                )
              }
            >
              {busy ? "Submitting…" : "Submit for underwriting review"}
            </button>
            <button className="auth-mode-toggle" type="button" onClick={onSignOut}>Sign out</button>
          </div>
        </div>
      ) : (
        <div className="quote-submit-block">
          <p>Sign in or create an account to save this quote request to your account.</p>
          <AuthPanel onAuthenticated={onAuthenticated} />
        </div>
      )}
    </section>
  );
}

function QuoteConfirmation({ quote }) {
  const termsSnapshot = quote.consent?.configuration;
  return (
    <section className="quote-confirmation">
      <p className="section-eyebrow">REQUEST SAVED</p>
      <h1>Submitted for human review</h1>
      <p>
        Reference <strong>{quote.id}</strong> · Status{" "}
        <strong>Submitted for Review</strong>
      </p>
      <p>
        Submitted{" "}
        <strong>
          {quote.createdAt
            ? new Date(quote.createdAt).toLocaleString()
            : "at the server-confirmed time"}
        </strong>
      </p>
      <div className="confirmation-estimate">
        <span>Illustrative premium estimate</span>
        <strong>{formatINR(quote.premiumEstimate.estimatedPremiumRupees)}</strong>
      </div>
      <dl className="quote-summary-grid">
        <div><dt>Production</dt><dd>{quote.inputs.productionTitle}</dd></div>
        <div><dt>Applicant</dt><dd>{quote.inputs.applicantName}</dd></div>
        <div><dt>Contact email</dt><dd>{quote.inputs.applicantEmail}</dd></div>
        <div><dt>Contact phone</dt><dd>{quote.inputs.applicantPhone}</dd></div>
        <div><dt>Production company</dt><dd>{quote.inputs.productionCompany}</dd></div>
        <div><dt>Production plan</dt><dd>{quote.inputs.plan.name}</dd></div>
        <div><dt>Production dates</dt><dd>{quote.inputs.productionStartDate} to {quote.inputs.productionEndDate}</dd></div>
        <div><dt>Declared eligible equipment</dt><dd>{formatINR(quote.inputs.totalEquipmentValueRupees)}</dd></div>
        <div><dt>Requested equipment sum insured</dt><dd>{formatINR(quote.inputs.requestedEquipmentLimitRupees)}</dd></div>
        <div><dt>Requested extra-expense limit</dt><dd>{formatINR(quote.inputs.requestedExtraExpenseLimitRupees)}</dd></div>
        <div><dt>Equipment deductible at submission</dt><dd>{formatINR(termsSnapshot?.deductibles.equipmentRupees ?? deductibleConfig.equipmentRupees)}</dd></div>
        <div><dt>Extra-expense deductible at submission</dt><dd>{formatINR(termsSnapshot?.deductibles.extraExpenseRupees ?? deductibleConfig.extraExpenseRupees)}</dd></div>
        <div><dt>Terms version acknowledged</dt><dd>{quote.consent?.termsVersion ?? "Legacy quote"}</dd></div>
        {quote.consent?.acceptedAt && (
          <div><dt>Acknowledged at</dt><dd>{new Date(quote.consent.acceptedAt).toLocaleString()}</dd></div>
        )}
      </dl>
      <p>
        This request is not an issued policy, offer or coverage confirmation.
        The estimate is illustrative and subject to review.
      </p>
      {quote.consent?.acknowledgements && (
        <p>
          Recorded {quote.consent.acknowledgements.length} required
          acknowledgements against terms version {quote.consent.termsVersion}.
        </p>
      )}
      {quote.underwriting.reasons.length > 0 && (
        <div className="underwriting-review">
          <h2>Review notes</h2>
          <ul>{quote.underwriting.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </div>
      )}
      <Link className="detail-button" to="/quotes">View my quote requests</Link>
    </section>
  );
}

function MyQuotesPage({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const [user, setUser] = useState(null);
  const [quotes, setQuotes] = useState([]);
  const [boxOfficeApplications, setBoxOfficeApplications] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function loadQuotes() {
    setError("");
    try {
      const [{ user: signedInUser }, { quotes: ownedQuotes }] = await Promise.all([
        apiRequest("auth/me"),
        apiRequest("quotes"),
      ]);
      setUser(signedInUser);
      setQuotes(ownedQuotes);
      try {
        const { applications: ownedBoxOfficeApplications } = await apiRequest(
          "box-office/applications",
        );
        setBoxOfficeApplications(ownedBoxOfficeApplications);
      } catch (requestError) {
        setError(`Production quote requests loaded. Box Office applications could not be loaded: ${requestError.message}`);
      }
    } catch (requestError) {
      if (requestError.status === 401) {
        setUser(null);
      } else {
        setError(requestError.message);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadQuotes();
  }, []);

  return (
    <PageFrame
      onNotice={onNotice}
      onChooseProduct={onChooseProduct}
      menuOpen={menuOpen}
      setMenuOpen={setMenuOpen}
    >
      <main className="coverage-content account-content">
        <div className="quote-page-heading">
          <p className="section-eyebrow">PRIVATE ACCOUNT AREA</p>
          <h1>My quote requests</h1>
        </div>
        <p><Link className="text-link" to="/box-office/applications">View my Box Office applications →</Link></p>
        {loading && <p className="loading-message">Loading quote requests…</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {!loading && !user && <AuthPanel onAuthenticated={loadQuotes} />}
        {!loading && user && quotes.length === 0 && boxOfficeApplications.length === 0 && (
          <section className="empty-quotes">
            <h2>No submitted quote requests</h2>
            <p>Requests you submit for human underwriting review will appear here.</p>
            <Link className="detail-button" to="/quote/production">Start a Production quote</Link>
          </section>
        )}
        {quotes.length > 0 && (
          <div className="owned-quotes">
            {quotes.map((quote) => (
              <article className="owned-quote-card" key={quote.id}>
                <div>
                  <p className="section-eyebrow">{quote.id}</p>
                  <h2>{quote.inputs.productionTitle}</h2>
                  <p>{quote.inputs.productionCompany} · {formatINR(quote.premiumEstimate.estimatedPremiumRupees)} estimate</p>
                </div>
                <div className="quote-status">Submitted for Review</div>
                <Link className="text-link" to={`/quotes/${encodeURIComponent(quote.id)}`}>View summary →</Link>
              </article>
            ))}
          </div>
        )}
        {boxOfficeApplications.length > 0 && (
          <section className="owned-quotes">
            <h2>Box Office applications</h2>
            {boxOfficeApplications.map((application) => {
              const customerStatus = getCustomerFacingBoxOfficeStatus(application);
              const clarificationOutstanding = hasOutstandingBoxOfficeClarification(application);
              const latestReviewerDecision = getLatestBoxOfficeReviewerDecision(application);
              return (
                <article className="owned-quote-card" key={application.id}>
                  <div>
                    <p className="section-eyebrow">{application.id}</p>
                    <h3>{application.film.title}</h3>
                    <p>{application.applicant.company} · proposed release {application.release.theatricalDate}</p>
                    {latestReviewerDecision && (
                      <p className="portal-review-request">
                        Latest reviewer decision: {boxOfficeApplicationStatusLabel(latestReviewerDecision.decision)} · {latestReviewerDecision.reason}
                      </p>
                    )}
                  </div>
                  <div className="quote-status">{boxOfficeApplicationStatusLabel(customerStatus)}</div>
                  <Link className="text-link" to={`/box-office/applications/${encodeURIComponent(application.id)}`}>
                    {clarificationOutstanding ? "Respond to clarification →" : "View application →"}
                  </Link>
                </article>
              );
            })}
          </section>
        )}
      </main>
    </PageFrame>
  );
}

function QuoteDetailPage({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const location = useLocation();
  const [quote, setQuote] = useState(null);
  const [requiresLogin, setRequiresLogin] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const reference = decodeURIComponent(location.pathname.split("/").pop());
    apiRequest(`quotes/${encodeURIComponent(reference)}`)
      .then(({ quote: savedQuote }) => {
        if (active) setQuote(savedQuote);
      })
      .catch((requestError) => {
        if (!active) return;
        if (requestError.status === 401) setRequiresLogin(true);
        else setError(requestError.message);
      });
    return () => {
      active = false;
    };
  }, [location.pathname]);

  return (
    <PageFrame
      onNotice={onNotice}
      onChooseProduct={onChooseProduct}
      menuOpen={menuOpen}
      setMenuOpen={setMenuOpen}
    >
      <main className="coverage-content account-content">
        {requiresLogin ? (
          <AuthPanel onAuthenticated={() => window.location.reload()} />
        ) : error ? (
          <p className="form-error" role="alert">{error}</p>
        ) : quote ? (
          <QuoteConfirmation quote={quote} />
        ) : (
          <p className="loading-message">Loading quote summary…</p>
        )}
      </main>
    </PageFrame>
  );
}

function BoxOfficeApplicationsPage({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const [applications, setApplications] = useState([]);
  const [user, setUser] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function loadApplications() {
    setLoading(true);
    setError("");
    try {
      const [{ user: signedInUser }, { applications: ownedApplications }] =
        await Promise.all([apiRequest("auth/me"), apiRequest("box-office/applications")]);
      setUser(signedInUser);
      setApplications(ownedApplications);
    } catch (requestError) {
      if (requestError.status === 401) setUser(null);
      else setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadApplications();
  }, []);

  return (
    <PageFrame onNotice={onNotice} onChooseProduct={onChooseProduct} menuOpen={menuOpen} setMenuOpen={setMenuOpen}>
      <main className="coverage-content account-content">
        <div className="quote-page-heading">
          <p className="section-eyebrow">PRIVATE ACCOUNT AREA</p>
          <h1>My Box Office applications</h1>
          <p className="coverage-lead">Only applications submitted from your account are shown here.</p>
        </div>
        {loading && <p className="loading-message">Loading your applications…</p>}
        {error && <div><p className="form-error" role="alert">{error}</p><button className="outline-link" type="button" onClick={loadApplications}>Retry</button></div>}
        {!loading && !user && <AuthPanel onAuthenticated={loadApplications} />}
        {!loading && user && applications.length === 0 && (
          <section className="empty-quotes">
            <h2>No Box Office applications</h2>
            <p>Submitted applications are saved to your authenticated account.</p>
            <Link className="detail-button" to="/quote/box-office">Start an application</Link>
          </section>
        )}
        {applications.length > 0 && (
          <div className="owned-quotes">
            {applications.map((application) => (
              <article className="owned-quote-card" key={application.id}>
                <div>
                  <p className="section-eyebrow">{application.id}</p>
                  <h2>{application.film.title}</h2>
                  <p>{application.applicant.company} · proposed release {application.release.theatricalDate}</p>
                </div>
                <div className="quote-status">{application.status.replaceAll("_", " ")}</div>
                <Link className="text-link" to={`/box-office/applications/${encodeURIComponent(application.id)}`}>View application →</Link>
              </article>
            ))}
          </div>
        )}
      </main>
    </PageFrame>
  );
}

function EvidenceReferenceForm({ document, value, onChange, onSubmit, saving }) {
  return (
    <form className="auth-form document-reference-form" onSubmit={(event) => onSubmit(document.id, event)}>
      <label>
        Evidence reference only (no file upload)
        <input
          required
          minLength="2"
          maxLength="240"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <button className="outline-link" type="submit" disabled={saving}>
        {saving ? "Submitting…" : "Submit reference for review"}
      </button>
    </form>
  );
}

function BoxOfficeApplicationDetailPage({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const location = useLocation();
  const [application, setApplication] = useState(null);
  const [requiresLogin, setRequiresLogin] = useState(false);
  const [error, setError] = useState("");
  const [proposedDate, setProposedDate] = useState("");
  const [changeReason, setChangeReason] = useState("");
  const [savingChange, setSavingChange] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState("");
  const [withdrawing, setWithdrawing] = useState(false);
  const [documentEvidence, setDocumentEvidence] = useState({});
  const [customerResponse, setCustomerResponse] = useState("");
  const [responseEvidenceReferences, setResponseEvidenceReferences] = useState("");
  const [savingDocumentId, setSavingDocumentId] = useState("");
  const [sendingResponse, setSendingResponse] = useState(false);
  const [responseFormOpen, setResponseFormOpen] = useState(false);

  async function loadApplication() {
    setError("");
    const reference = decodeURIComponent(location.pathname.split("/").pop());
    try {
      const { application: savedApplication } = await apiRequest(
        `box-office/applications/${encodeURIComponent(reference)}`,
      );
      setApplication(savedApplication);
    } catch (requestError) {
      if (requestError.status === 401) setRequiresLogin(true);
      else setError(requestError.message);
    }
  }

  useEffect(() => {
    loadApplication();
  }, [location.pathname]);

  async function requestReleaseChange(event) {
    event.preventDefault();
    setError("");
    setSavingChange(true);
    try {
      const { application: updated } = await apiRequest(
        `box-office/applications/${encodeURIComponent(application.id)}/release-date-changes`,
        {
          method: "POST",
          body: JSON.stringify({ proposedDate, reason: changeReason }),
        },
      );
      setApplication(updated);
      setProposedDate("");
      setChangeReason("");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSavingChange(false);
    }
  }

  async function withdrawApplication(event) {
    event.preventDefault();
    setError("");
    setWithdrawing(true);
    try {
      const { application: updated } = await apiRequest(
        `box-office/applications/${encodeURIComponent(application.id)}/withdraw`,
        {
          method: "POST",
          body: JSON.stringify({ reason: withdrawReason }),
        },
      );
      setApplication(updated);
      setWithdrawReason("");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setWithdrawing(false);
    }
  }

  async function submitDocumentReference(documentId, event) {
    event.preventDefault();
    setError("");
    setSavingDocumentId(documentId);
    try {
      const { application: updated } = await apiRequest(
        `box-office/applications/${encodeURIComponent(application.id)}/documents`,
        {
          method: "POST",
          body: JSON.stringify({
            documentId,
            evidenceReference: documentEvidence[documentId] ?? "",
          }),
        },
      );
      setApplication(updated);
      setDocumentEvidence((current) => ({ ...current, [documentId]: "" }));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSavingDocumentId("");
    }
  }

  async function submitCustomerResponse(event) {
    event.preventDefault();
    setError("");
    const message = customerResponse.trim();
    const evidenceReferences = responseEvidenceReferences
      .split(/\r?\n/)
      .map((reference) => reference.trim())
      .filter(Boolean);
    if (message.length < 5) {
      setError("Enter a response of at least 5 characters.");
      return;
    }
    if (
      evidenceReferences.length > 10 ||
      evidenceReferences.some((reference) => reference.length < 2 || reference.length > 240) ||
      new Set(evidenceReferences.map((reference) => reference.toLowerCase())).size !== evidenceReferences.length
    ) {
      setError("Provide up to 10 unique evidence references, each between 2 and 240 characters.");
      return;
    }
    setSendingResponse(true);
    try {
      const { application: updated } = await apiRequest(
        `box-office/applications/${encodeURIComponent(application.id)}/responses`,
        {
          method: "POST",
          body: JSON.stringify({ message, evidenceReferences }),
        },
      );
      setApplication(updated);
      setCustomerResponse("");
      setResponseEvidenceReferences("");
      setResponseFormOpen(false);
      onNotice("Your clarification response was submitted and is awaiting reviewer review.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSendingResponse(false);
    }
  }

  const customerStatus = application
    ? getCustomerFacingBoxOfficeStatus(application)
    : null;
  const clarificationOutstanding = application
    ? hasOutstandingBoxOfficeClarification(application)
    : false;
  const latestReviewerDecision = application
    ? getLatestBoxOfficeReviewerDecision(application)
    : null;
  const policyFinancial =
    application?.policy?.financialSnapshot ??
    application?.policy?.snapshot?.financial ??
    application?.riskBasedPremiumCalculations?.at(-1) ??
    null;
  const policyMoney = (amount) =>
    Number.isFinite(amount) ? formatINR(amount) : "Not recorded";

  return (
    <PageFrame onNotice={onNotice} onChooseProduct={onChooseProduct} menuOpen={menuOpen} setMenuOpen={setMenuOpen}>
      <main className="coverage-content account-content">
        {requiresLogin ? (
          <AuthPanel onAuthenticated={() => { setRequiresLogin(false); loadApplication(); }} />
        ) : error && !application ? (
          <div><p className="form-error" role="alert">{error}</p><button className="outline-link" type="button" onClick={loadApplication}>Retry</button></div>
        ) : !application ? (
          <p className="loading-message">Loading saved application…</p>
        ) : (
          <section className="quote-confirmation">
            <p className="section-eyebrow">BOX OFFICE APPLICATION / {application.id}</p>
            <h1>{application.film.title}</h1>
            {location.state?.submittedNow && <p className="form-notice" role="status">The backend saved your application successfully.</p>}
            <section className={`application-status-card${clarificationOutstanding ? " clarification-required" : ""}`} aria-label="Application status">
              <span className="quote-status">{boxOfficeApplicationStatusLabel(customerStatus)}</span>
              <p>{application.policy
                ? `Policy ${application.policy.policyNumber ?? application.policy.id} was issued ${application.policy.issuedAt ? `on ${new Date(application.policy.issuedAt).toLocaleDateString()}` : "on an unrecorded date"}; it is active in the prototype workflow and does not provide real insurance coverage.`
                : "This application remains subject to reviewer decision. Submission is not a policy or offer of cover."}</p>
            </section>
            {latestReviewerDecision && <p className="portal-review-request">Latest reviewer decision: {boxOfficeApplicationStatusLabel(latestReviewerDecision.decision)} · {latestReviewerDecision.reason} · {new Date(latestReviewerDecision.occurredAt).toLocaleString()}</p>}
            {!application.reviewOutcome && application.underwriting?.reviewerNotes?.length > 0 && <p className="portal-review-request">Latest reviewer note: {application.underwriting.reviewerNotes.at(-1).note}</p>}
            {error && <p className="form-error" role="alert">{error}</p>}
            <dl className="application-quick-summary" aria-label="Applicant and film summary">
              <div><dt>Applicant</dt><dd>{application.applicant.name} · {application.applicant.company}</dd></div>
              <div><dt>Film</dt><dd>{application.film.type} · {application.film.territory}</dd></div>
              <div><dt>Proposed release</dt><dd>{application.release.theatricalDate}</dd></div>
              <div><dt>Production budget</dt><dd>{formatINR(application.film.productionBudgetRupees)}</dd></div>
            </dl>
            {policyFinancial && (
              <section className="portal-record-card" aria-label="Premium calculation and policy snapshot">
                <h2>{application.policy ? "Issued policy financial snapshot" : "Latest premium calculation"}</h2>
                <dl className="portal-details">
                  <div><dt>{application.policy ? "Approved production budget" : "Production budget from application"}</dt><dd>{policyMoney(policyFinancial.approvedProductionBudgetRupees)}</dd></div>
                  <div><dt>Revenue threshold</dt><dd>{policyMoney(policyFinancial.revenueThresholdRupees)}</dd></div>
                  <div><dt>Insured limit</dt><dd>{policyMoney(policyFinancial.insuredLimitRupees)}</dd></div>
                  <div><dt>Base premium</dt><dd>{policyMoney(policyFinancial.basePremiumRupees)} at {Number.isFinite(policyFinancial.basePremiumRate) ? `${(policyFinancial.basePremiumRate * 100).toFixed(2)}%` : "rate unavailable"}</dd></div>
                  <div><dt>Risk loading</dt><dd>{policyMoney(policyFinancial.riskLoadingPremiumRupees)} at {Number.isFinite(policyFinancial.riskLoadingRate) ? `${(policyFinancial.riskLoadingRate * 100).toFixed(2)}%` : "rate unavailable"}</dd></div>
                  <div><dt>Total premium</dt><dd>{policyMoney(policyFinancial.totalPremiumRupees ?? policyFinancial.calculatedPremiumRupees)}</dd></div>
                  <div><dt>Currency</dt><dd>{application.policy?.currency ?? policyFinancial.currency ?? "INR"}</dd></div>
                  <div><dt>Movie release date</dt><dd>{application.policy?.movieReleaseDate ?? application.release.theatricalDate}</dd></div>
                </dl>
                {application.policy && (
                  <>
                    <p>Policy status: <strong>{boxOfficeApplicationStatusLabel(application.policy.status)}</strong> · issued {new Date(application.policy.issuedAt).toLocaleDateString()}</p>
                    <p>Accepted revenue streams: {(application.policy.acceptedRevenueStreams ?? application.policy.snapshot?.acceptedRevenueStreams ?? []).map((stream) => String(stream.category ?? "Other").replaceAll("_", " ")).join(", ") || "None recorded"}.</p>
                    <details>
                      <summary>Policy terms and exclusions</summary>
                      {(application.policy.policyTerms?.terms ?? application.policy.snapshot?.policyTerms?.terms ?? []).map((term) => <p key={term.heading}><strong>{term.heading}:</strong> {term.text}</p>)}
                      {(application.policy.policyTerms?.exclusions ?? application.policy.snapshot?.policyTerms?.exclusions ?? []).map((term) => <p key={term.heading}><strong>Exclusions — {term.heading}:</strong> {term.text}</p>)}
                      <p>Billing status: {application.policy.billingRules?.status ?? application.policy.snapshot?.billingRules?.status ?? application.payment?.status ?? "not configured"}.</p>
                    </details>
                  </>
                )}
              </section>
            )}
            {clarificationOutstanding && (
              <section className="clarification-response-panel">
                <p className="section-eyebrow">ACTION REQUIRED</p>
                <h2>Additional information required</h2>
                <p className="clarification-reason">
                  {latestReviewerDecision?.decision === "needs_clarification"
                    ? latestReviewerDecision.reason
                    : application.underwriting?.reviewerNotes?.at(-1)?.note || "The reviewer has requested additional information."}
                </p>
                {!responseFormOpen ? (
                  <button className="detail-button" type="button" onClick={() => setResponseFormOpen(true)}>
                    Respond to clarification
                  </button>
                ) : (
                  <form className="auth-form" onSubmit={submitCustomerResponse}>
                    <label>Your response<textarea required minLength="5" maxLength="2000" value={customerResponse} onChange={(event) => setCustomerResponse(event.target.value)} /></label>
                    <label>Evidence/document references (optional, one per line)
                      <textarea maxLength="2400" value={responseEvidenceReferences} onChange={(event) => setResponseEvidenceReferences(event.target.value)} />
                      <span className="field-help">Reference details only. This prototype does not support file uploads.</span>
                    </label>
                    <div className="response-form-actions">
                      <button className="outline-link" type="button" disabled={sendingResponse} onClick={() => setResponseFormOpen(false)}>Cancel</button>
                      <button className="detail-button" type="submit" disabled={sendingResponse || customerResponse.trim().length < 5}>{sendingResponse ? "Submitting…" : "Submit response"}</button>
                    </div>
                  </form>
                )}
              </section>
            )}
            <details className="application-accordion">
              <summary><span>Overview</span><span className="application-accordion-hint">Applicant, film and revenue details</span></summary>
              <div className="application-accordion-content">
            <dl className="application-summary">
              <div><dt>Applicant</dt><dd>{application.applicant.name} · {application.applicant.company}</dd></div>
              <div><dt>Film</dt><dd>{application.film.title} · {application.film.type}</dd></div>
              <div><dt>Proposed release / territory</dt><dd>{application.release.theatricalDate} · {application.film.territory}</dd></div>
              <div><dt>Production budget</dt><dd>{formatINR(application.film.productionBudgetRupees)}</dd></div>
              <div><dt>Self-declared contracted INR revenue</dt><dd>{formatOptionalMoney(application.selfDeclaredContractedNetRevenueRupees, "INR")} (unverified)</dd></div>
              <div><dt>Document planning date</dt><dd>{application.deadlines.documentDueDate} (prototype reminder only)</dd></div>
              <div><dt>Premium planning date</dt><dd>{application.deadlines.premiumDueDate} (not a payment deadline)</dd></div>
              <div><dt>Submitted</dt><dd>{new Date(application.createdAt).toLocaleString()}</dd></div>
              {application.premiumEstimate && <div><dt>Illustrative indicative premium</dt><dd>{formatOptionalMoney(application.premiumEstimate.estimatedPremiumRupees, "INR")} · not an offer</dd></div>}
            </dl>
            <h2>Revenue schedule</h2>
            <div className="table-responsive">
              <table className="application-table">
                <thead><tr><th>Revenue / evidence</th><th>Class</th><th>Gross</th><th>Producer share</th><th>Deductions</th><th>Applicant declared net</th><th>Reviewer accepted net</th><th>Verified net</th><th>Review status</th></tr></thead>
                <tbody>{application.revenueStreams.map((stream) => <tr key={stream.id ?? stream.agreementReference}>
                  <td>{stream.category.replaceAll("_", " ")} / {stream.currency} / {stream.territory}<br />Agreement: {stream.agreementReference}<br />Evidence reference: {stream.evidenceReference || "not supplied"}</td>
                  <td>{stream.classification}</td>
                  <td>{formatOptionalMoney(stream.grossAmount, stream.currency)}</td>
                  <td>{formatOptionalMoney(stream.producerShareAmount, stream.currency)}</td>
                  <td>{formatOptionalMoney(stream.deductionsAmount, stream.currency)}</td>
                  <td>{formatOptionalMoney(stream.declaredNetProducerRevenue, stream.currency)}</td>
                  <td>{formatOptionalMoney(stream.reviewerAcceptedNetRevenueRupees, stream.currency, "Not accepted")}</td>
                  <td>{formatOptionalMoney(stream.verifiedNetProducerRevenueRupees, stream.currency, "Not verified")}</td>
                  <td>{stream.acceptanceStatus.replaceAll("_", " ")} / {stream.verificationStatus.replaceAll("_", " ")}</td>
                </tr>)}</tbody>
              </table>
            </div>
            {(application.calculationDrafts ?? []).length > 0 && (
              <>
                <h2>Illustrative calculation history</h2>
                {application.calculationDrafts.map((draft) => (
                  <section className="application-summary" key={draft.id}>
                    <p><strong>Draft only · {new Date(draft.createdAt).toLocaleString()}</strong> · configuration {draft.configurationVersion} · reviewer {draft.decision.reviewerId}</p>
                    <p>Premium breakdown: budget {formatINR(draft.premiumEstimate.approvedProductionBudgetRupees)} · threshold {formatINR(draft.premiumEstimate.revenueThresholdRupees)} · insured limit {formatINR(draft.premiumEstimate.insuredLimitRupees)} · base premium {formatINR(draft.premiumEstimate.basePremiumRupees)} · risk loading {formatINR(draft.premiumEstimate.riskLoadingPremiumRupees)} · total {formatINR(draft.premiumEstimate.totalPremiumRupees)}.</p>
                    {draft.premiumEstimate.riskAssessment && <p>Existing risk assessment: {draft.premiumEstimate.riskAssessment.riskCategory} · {draft.premiumEstimate.riskAssessment.riskScore}/100 · assessed {new Date(draft.premiumEstimate.riskAssessment.assessmentTimestamp).toLocaleString()}.</p>}
                    <p>Currency: {draft.currency}. Configuration status: {draft.premiumEstimate.configurationStatus}. Deductible assumption: {(draft.inputs.deductiblePercentage * 100).toFixed(2)}%.</p>
                    <p>Verified eligible revenue: {draft.revenueCalculation.includedReceipts.length > 0 ? formatINR(draft.revenueCalculation.verifiedEligibleRevenueRupees) : "not established"}; excluded revenue entries: {draft.revenueCalculation.excludedReceipts.length}.</p>
                    <p>Benchmark arithmetic: {draft.shortfallCalculation.arithmeticShortfallRupees === null ? draft.shortfallCalculation.reason : formatINR(draft.shortfallCalculation.arithmeticShortfallRupees)} ({draft.shortfallCalculation.status.replaceAll("_", " ")}).</p>
                    <p>Candidate eligible loss: {draft.lossCalculation.candidateEligibleLossRupees === null ? "not entered" : formatINR(draft.lossCalculation.candidateEligibleLossRupees)}; it is not verified. No payout is calculated or approved.</p>
                    <p>Reviewer draft rationale: {draft.decision.reason}</p>
                  </section>
                ))}
              </>
            )}
              </div>
            </details>
            <details className="application-accordion">
              <summary><span>Documents &amp; Evidence</span><span className="application-accordion-hint">{application.documents.length} checklist items</span></summary>
              <div className="application-accordion-content">
            <h2>Document checklist</h2>
            <ul className="detail-bullets">{application.documents.map((document) => (
              <li key={document.id}>
                {document.label}: <strong>{document.status.replaceAll("_", " ")}</strong>
                {document.evidenceReference ? ` · reference: ${document.evidenceReference}` : ""}
                {document.reviewerNote ? ` · reviewer note: ${document.reviewerNote}` : ""}
                {["not_submitted", "more_information_required", "rejected"].includes(document.status) && (
                  <EvidenceReferenceForm
                    document={document}
                    value={documentEvidence[document.id] ?? ""}
                    onChange={(value) => setDocumentEvidence((current) => ({ ...current, [document.id]: value }))}
                    onSubmit={submitDocumentReference}
                    saving={savingDocumentId === document.id}
                  />
                )}
              </li>
            ))}</ul>
            {application.reviewFlags.length > 0 && <><h2>Items for human review</h2><ul className="detail-bullets">{application.reviewFlags.map((flag) => <li key={flag.code}>{flag.details}</li>)}</ul></>}
            <p className="deductible-notice">No confirmed revenue, eligible benchmark, policy limit, payment, policy or claim status is represented by this record. No premium is available unless an authorized reviewer records a draft estimate.</p>
              </div>
            </details>
            <details className="application-accordion">
                <summary><span>Review History</span><span className="application-accordion-hint">{(application.reviewDecisions ?? []).length + (application.customerResponses ?? []).length} events</span></summary>
                <div className="application-accordion-content">
                {((application.reviewDecisions ?? []).length > 0 || (application.customerResponses ?? []).length > 0) ? (
                <div className="clarification-history">
                  {[...(application.reviewDecisions ?? []).map((decision, index) => ({
                    kind: "reviewer",
                    id: `decision-${decision.occurredAt}-${index}`,
                    message: decision.reason,
                    label: `Reviewer · ${decision.decision.replaceAll("_", " ")}`,
                    occurredAt: decision.occurredAt,
                  })), ...(application.customerResponses ?? []).map((response, index) => ({
                    ...response,
                    kind: "customer",
                    id: `response-${response.submittedAt}-${index}`,
                    label: "Customer response submitted",
                    occurredAt: response.submittedAt,
                  }))].sort((left, right) => new Date(left.occurredAt) - new Date(right.occurredAt)).map((entry) => (
                    <article className={`clarification-history-entry ${entry.kind}`} key={entry.id}>
                      <strong>{entry.label}</strong>
                      <p>{entry.message}</p>
                      {entry.kind === "customer" && entry.evidenceReferences?.length > 0 && (
                        <p>Evidence references: {entry.evidenceReferences.join(", ")}</p>
                      )}
                      <time dateTime={entry.occurredAt}>{new Date(entry.occurredAt).toLocaleString()}</time>
                    </article>
                  ))}
                </div>
                ) : <p className="reviewer-muted">No reviewer decisions or clarification responses have been recorded.</p>}
                </div>
            </details>
            <details className="application-accordion">
              <summary><span>Manage Application</span><span className="application-accordion-hint">Date changes and withdrawal</span></summary>
              <div className="application-accordion-content">
            <h2>Request a release-date change</h2>
            <p className="field-help">A requested change is appended to the audit history and is not accepted automatically.</p>
            <form className="auth-form" onSubmit={requestReleaseChange}>
              <label>Proposed new release date<input required type="date" value={proposedDate} onChange={(event) => setProposedDate(event.target.value)} /></label>
              <label>Reason<textarea required minLength="5" maxLength="1000" value={changeReason} onChange={(event) => setChangeReason(event.target.value)} /></label>
              <button className="outline-link" type="submit" disabled={savingChange}>{savingChange ? "Submitting…" : "Request date change"}</button>
            </form>
            {(application.releaseDateChangeRequests ?? []).length > 0 && <><h2>Release-date change history</h2><ul className="detail-bullets">{application.releaseDateChangeRequests.map((change) => <li key={change.requestedAt}>{change.previousDate} to {change.proposedDate} ({change.type}, {change.changeDays} days): {change.status}; {change.reason}</li>)}</ul></>}
            {!["withdrawn", "declined"].includes(application.status) && (
              <>
                <h2>Withdraw this application</h2>
                <p className="field-help">This closes the review request; it does not cancel or terminate an insurance policy.</p>
                <form className="auth-form" onSubmit={withdrawApplication}>
                  <label>Reason for withdrawal<textarea required minLength="5" maxLength="1000" value={withdrawReason} onChange={(event) => setWithdrawReason(event.target.value)} /></label>
                  <button className="outline-link" type="submit" disabled={withdrawing}>{withdrawing ? "Withdrawing…" : "Withdraw application"}</button>
                </form>
              </>
            )}
              </div>
            </details>
            <p className="field-help">Application submitted {new Date(application.createdAt).toLocaleString()} · terms {application.consent.termsVersion} · consent recorded by the server.</p>
            <Link className="detail-button" to="/box-office/applications">Back to my Box Office applications</Link>
          </section>
        )}
      </main>
    </PageFrame>
  );
}

function CustomerDashboardPage({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const { user, authLoading } = useContext(AuthContext);
  const location = useLocation();
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [claimApplicationId, setClaimApplicationId] = useState("");
  const [claimIncidentDate, setClaimIncidentDate] = useState("");
  const [claimDescription, setClaimDescription] = useState("");
  const [claimAmount, setClaimAmount] = useState("");
  const [claimEvidenceReferences, setClaimEvidenceReferences] = useState("");
  const [submittingClaim, setSubmittingClaim] = useState(false);
  const [claimError, setClaimError] = useState("");
  const [claimConfirmation, setClaimConfirmation] = useState("");
  const [claimEvidenceDrafts, setClaimEvidenceDrafts] = useState({});
  const [submittingEvidence, setSubmittingEvidence] = useState("");
  const section = location.pathname.split("/")[2] || "home";

  function PolicyDocumentDownload({ policy }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function download() {
      setBusy(true);
      setError("");
      try {
        const response = await fetch(
          `/api/box-office/applications/${encodeURIComponent(policy.applicationId)}/policy/pdf`,
          { credentials: "same-origin" },
        );
        if (!response.ok) {
          const result = await response.json().catch(() => ({}));
          throw new Error(result.error ?? "Policy PDF could not be downloaded.");
        }
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = policy.document?.fileName ?? `${policy.policyNumber ?? "policy"}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      } catch (requestError) {
        setError(requestError.message);
      } finally {
        setBusy(false);
      }
    }

    return (
      <section className="policy-document-section" aria-label="Policy document">
        <h3>Policy document</h3>
        {policy.document ? (
          <>
            <p>Available · version {policy.document.version ?? "not recorded"} · generated {date(policy.document.generatedAt)}</p>
            <button className="outline-link" type="button" onClick={download} disabled={busy}>
              {busy ? "Preparing PDF…" : "Download Policy PDF"}
            </button>
          </>
        ) : (
          <>
            <p className="field-help">The policy document is not yet attached. Download to generate the persisted policy document.</p>
            <button className="outline-link" type="button" onClick={download} disabled={busy || !policy.applicationId}>
              {busy ? "Generating PDF…" : "Generate Policy PDF"}
            </button>
          </>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>
    );
  }

  function ClaimSettlementDownload({ claim }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function download() {
      setBusy(true);
      setError("");
      try {
        const response = await fetch(
          `/api/box-office/applications/${encodeURIComponent(claim.applicationId)}/claims/${encodeURIComponent(claim.id)}/settlement-statement/pdf`,
          { credentials: "same-origin" },
        );
        if (!response.ok) {
          const result = await response.json().catch(() => ({}));
          throw new Error(result.error ?? "Settlement statement could not be downloaded.");
        }
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = claim.settlementDocument?.fileName ?? `${claim.id}-settlement-statement.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      } catch (requestError) {
        setError(requestError.message);
      } finally {
        setBusy(false);
      }
    }

    return (
      <section className="policy-document-section" aria-label="Claim settlement statement">
        <h3>Claim Settlement Statement / Payout Receipt</h3>
        <p>{claim.settlementDocument ? `Available · generated ${date(claim.settlementDocument.generatedAt)}` : "The statement will be generated securely when downloaded."}</p>
        <button className="outline-link" type="button" onClick={download} disabled={busy}>
          {busy ? "Preparing PDF…" : "Download settlement statement"}
        </button>
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>
    );
  }

  function BillingControls({ policy, onUpdated }) {
    const [plan, setPlan] = useState(policy.billing?.plan ?? "");
    const [installmentCount, setInstallmentCount] = useState(
      String(policy.billing?.installmentCount || 2),
    );
    const [amount, setAmount] = useState("");
    const [paymentReference, setPaymentReference] = useState("");
    const [busy, setBusy] = useState(false);
    const [billingError, setBillingError] = useState("");
    const [latestInvoice, setLatestInvoice] = useState(null);
    const billing = policy.billing;
    if (!policy.applicationId || !billing) return null;

    async function selectPlan(event) {
      event.preventDefault();
      setBillingError("");
      setBusy(true);
      try {
        await apiRequest(
          `box-office/applications/${encodeURIComponent(policy.applicationId)}/billing/plan`,
          {
            method: "POST",
            body: JSON.stringify({
              plan,
              installmentCount: plan === "installments" ? Number(installmentCount) : undefined,
            }),
          },
        );
        await onUpdated();
      } catch (requestError) {
        setBillingError(requestError.message);
      } finally {
        setBusy(false);
      }
    }

    async function makePayment(event) {
      event.preventDefault();
      setBillingError("");
      setBusy(true);
      try {
        const result = await apiRequest(
          `box-office/applications/${encodeURIComponent(policy.applicationId)}/billing/payments`,
          {
            method: "POST",
            body: JSON.stringify({
              amountRupees: Number(amount),
              paymentReference,
            }),
          },
        );
        setLatestInvoice(result.invoice);
        setAmount("");
        setPaymentReference("");
        await onUpdated();
      } catch (requestError) {
        setBillingError(requestError.message);
      } finally {
        setBusy(false);
      }
    }

    async function downloadInvoice(invoice) {
      setBillingError("");
      try {
        const response = await fetch(
          `/api/box-office/applications/${encodeURIComponent(policy.applicationId)}/billing/invoices/${encodeURIComponent(invoice.id)}/pdf`,
          { credentials: "same-origin" },
        );
        if (!response.ok) {
          const result = await response.json().catch(() => ({}));
          throw new Error(result.error ?? "Invoice PDF could not be downloaded.");
        }
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${invoice.invoiceNumber}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      } catch (requestError) {
        setBillingError(requestError.message);
      }
    }

    async function generateInvoice(payment) {
      setBillingError("");
      setBusy(true);
      try {
        const result = await apiRequest(
          `box-office/applications/${encodeURIComponent(policy.applicationId)}/billing/invoices/${encodeURIComponent(payment.id)}`,
          {
            method: "POST",
            body: JSON.stringify({
              paymentId: payment.id,
              paymentReference: payment.paymentReference,
            }),
          },
        );
        setLatestInvoice(result.invoice);
        await onUpdated();
      } catch (requestError) {
        setBillingError(requestError.message);
      } finally {
        setBusy(false);
      }
    }

    return (
      <div className="portal-billing-controls">
        <p><strong>Billing</strong> · {typeof billing.status === "string" ? billing.status.replaceAll("_", " ") : "status unavailable"} · due {billing.dueDate || "Select a plan"}</p>
        <p>Total premium: {money(billing.totalPremiumRupees)} · paid: {money(billing.paidAmountRupees)} · remaining: {money(billing.remainingBalanceRupees)}</p>
        {!billing.plan && (
          <form className="auth-form" onSubmit={selectPlan}>
            <label>Payment option
              <select required value={plan} onChange={(event) => setPlan(event.target.value)}>
                <option value="">Select payment option</option>
                <option value="full">Pay in full</option>
                <option value="installments">Pay through installments</option>
              </select>
            </label>
            {plan === "installments" && (
              <label>Installment count
                <input type="number" min="2" max="12" step="1" value={installmentCount} onChange={(event) => setInstallmentCount(event.target.value)} />
              </label>
            )}
            <button className="outline-link" type="submit" disabled={busy || !plan}>{busy ? "Saving…" : "Choose payment plan"}</button>
          </form>
        )}
        {billing.plan && billing.status !== "paid" && Number(billing.remainingBalanceRupees) > 0 && (
          <form className="auth-form" onSubmit={makePayment}>
            <label>Simulated payment amount (INR)
              <input required type="number" min="1" max={billing.remainingBalanceRupees} step="1" value={amount} onChange={(event) => setAmount(event.target.value)} />
            </label>
            <label>Payment reference
              <input required minLength="3" maxLength="120" value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} placeholder="e.g. TEST-PAY-001" />
            </label>
            <button className="detail-button" type="submit" disabled={busy}>{busy ? "Processing…" : "Process simulated payment"}</button>
          </form>
        )}
        {Array.isArray(billing.payments) && billing.payments.length > 0 && (
          <ul className="portal-activity-list">{billing.payments.map((payment) => {
            const invoice = (Array.isArray(billing.invoices) ? billing.invoices : []).find(({ paymentId }) => paymentId === payment.id);
            return <li key={payment.id}><span className="portal-activity-dot" aria-hidden="true" /><div><strong>{payment.paymentReference} · {money(payment.amountRupees)}</strong><span>{new Date(payment.paidAt).toLocaleString()}</span></div>{invoice ? <button className="outline-link" type="button" onClick={() => downloadInvoice(invoice)}>Download PDF invoice</button> : <button className="outline-link" type="button" disabled={busy} onClick={() => generateInvoice(payment)}>Generate invoice</button>}</li>;
          })}</ul>
        )}
        {latestInvoice && <div className="invoice-success" role="status"><strong>Invoice {latestInvoice.invoiceNumber} is ready.</strong><button className="detail-button" type="button" onClick={() => downloadInvoice(latestInvoice)}>Download PDF invoice</button></div>}
        {Array.isArray(billing.invoices) && billing.invoices.length > 0 && <section className="invoice-history" aria-labelledby={`invoice-history-${policy.policyNumber}`}><h3 id={`invoice-history-${policy.policyNumber}`}>Invoices</h3>{billing.invoices.map((invoice) => <div className="invoice-history-row" key={invoice.id}><div><strong>{invoice.invoiceNumber}</strong><span>{date(invoice.paymentDate)} · {invoice.paymentReference}</span></div><strong>{money(invoice.amountRupees)}</strong><button className="outline-link" type="button" onClick={() => downloadInvoice(invoice)}>Download PDF</button></div>)}</section>}
        {billingError && <p className="form-error" role="alert">{billingError}</p>}
      </div>
    );
  }

  async function loadDashboard() {
    setLoading(true);
    setError("");
    try {
      const result = await apiRequest("customer/dashboard");
      setDashboard({
        ...result,
        applications: Array.isArray(result.applications) ? result.applications : [],
        quotes: Array.isArray(result.quotes) ? result.quotes : [],
        policies: Array.isArray(result.policies) ? result.policies : [],
        claims: Array.isArray(result.claims) ? result.claims : [],
        activity: Array.isArray(result.activity) ? result.activity : [],
      });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  async function submitClaim(event) {
    event.preventDefault();
    setClaimError("");
    setClaimConfirmation("");
    setSubmittingClaim(true);
    try {
      const evidenceReferences = claimEvidenceReferences
        .split(/\r?\n/)
        .map((reference) => reference.trim())
        .filter(Boolean);
      const { claim } = await apiRequest(
        `box-office/applications/${encodeURIComponent(claimApplicationId)}/claims`,
        {
          method: "POST",
          body: JSON.stringify({
            incidentDate: claimIncidentDate,
            description: claimDescription,
            claimedAmountRupees: claimAmount === "" ? null : Number(claimAmount),
            evidenceReferences,
          }),
        },
      );
      setClaimIncidentDate("");
      setClaimDescription("");
      setClaimAmount("");
      setClaimEvidenceReferences("");
      setClaimConfirmation(`Claim ${claim.id} was submitted for authorized human review.`);
      onNotice(`Claim ${claim.id} submitted for authorized human review.`);
      await loadDashboard();
    } catch (requestError) {
      setClaimError(requestError.message);
    } finally {
      setSubmittingClaim(false);
    }

    async function submitClaimEvidence(claim, event) {
      event.preventDefault();
      setClaimError("");
      const draft = claimEvidenceDrafts[claim.id] ?? {};
      setSubmittingEvidence(claim.id);
      try {
        await apiRequest(
          `box-office/applications/${encodeURIComponent(claim.applicationId)}/claims/${encodeURIComponent(claim.id)}/revenue-evidence`,
          {
            method: "POST",
            body: JSON.stringify({
              ...draft,
              grossAmount: Number(draft.grossAmount),
              producerShareAmount: Number(draft.producerShareAmount),
              deductionsAmount: Number(draft.deductionsAmount || 0),
            }),
          },
        );
        setClaimEvidenceDrafts((current) => ({ ...current, [claim.id]: {} }));
        onNotice("Revenue evidence was submitted and is awaiting reviewer verification.");
        await loadDashboard();
      } catch (requestError) {
        setClaimError(requestError.message);
      } finally {
        setSubmittingEvidence("");
      }
    }
  }

  const money = (amount, currency = "INR") =>
    Number.isSafeInteger(amount)
      ? `${amount.toLocaleString()} ${currency}`
      : "Not provided";
  const date = (value) =>
    typeof value === "string" && !Number.isNaN(Date.parse(value))
      ? new Date(value).toLocaleDateString()
      : "Not provided";
  const statusLabel = (value) =>
    typeof value === "string" ? boxOfficeApplicationStatusLabel(value) : "Status unavailable";
  const titleBySection = {
    home: "Customer dashboard",
    applications: "My applications",
    policies: "My policies",
    claims: "My claims",
    billing: "Billing & payments",
    documents: "My documents",
    notifications: "Notifications & activity",
    profile: "My profile",
  };
  function EmptyState({ title, children }) {
    return (
      <section className="portal-empty-state">
        <h2>{title}</h2>
        <p>{children}</p>
      </section>
    );
  }

  return (
    <PageFrame onNotice={onNotice} onChooseProduct={onChooseProduct} menuOpen={menuOpen} setMenuOpen={setMenuOpen}>
      <main className="coverage-content customer-portal">
        <header className="portal-heading">
          <div>
            <p className="section-eyebrow">CUSTOMER PORTAL</p>
            <h1>{section === "home" && dashboard ? `Welcome back, ${dashboard.user.displayName}` : titleBySection[section] ?? "Customer dashboard"}</h1>
            <p className="coverage-lead">
              {section === "home"
                ? "Review your CineShield submissions and any policy or claim records actually issued to your account."
                : "This information is loaded from records owned by your signed-in account."}
            </p>
          </div>
          <button className="detail-button" type="button" onClick={onChooseProduct}>Start an application</button>
        </header>
        {loading && <p className="loading-message" role="status">Loading your account records…</p>}
        {!loading && error && (
          <div className="portal-error">
            <p className="form-error" role="alert">{error}</p>
            {error.includes("Sign in") || !user ? (
              authLoading ? <p>Checking your account…</p> : <AuthPanel onAuthenticated={loadDashboard} />
            ) : (
              <button className="outline-link" type="button" onClick={loadDashboard}>Retry</button>
            )}
          </div>
        )}
        {!loading && !error && dashboard && section === "home" && (
          <>
            <section className="portal-summary-grid" aria-label="Account overview">
              {[
                ["Active policies", dashboard.summary.activePolicies],
                ["Issued policies", dashboard.summary.issuedPolicies ?? 0],
                ["Applications in progress", dashboard.summary.applicationsInProgress],
                ["Open claims", dashboard.summary.openClaims],
                ["Pending payments", dashboard.summary.pendingPayments],
              ].map(([label, count]) => (
                <article className="portal-summary-card" key={label}>
                  <span>{label}</span>
                  <strong>{count}</strong>
                </article>
              ))}
            </section>
            <section className="portal-panel">
              <div className="portal-panel-heading">
                <div><p className="section-eyebrow">RECENT ACTIVITY</p><h2>Account updates</h2></div>
                <Link className="text-link" to="/dashboard/notifications">View all activity →</Link>
              </div>
              {dashboard.activity.length ? (
                <ul className="portal-activity-list">
                  {dashboard.activity.slice(0, 6).map((activity) => (
                    <li key={activity.id}>
                      <span className="portal-activity-dot" aria-hidden="true" />
                      <div><strong>{activity.description}</strong><span>{activity.projectName} · {date(activity.occurredAt)}</span></div>
                    </li>
                  ))}
                </ul>
              ) : <EmptyState title="No activity yet">Account activity will appear here when an application or quote is submitted.</EmptyState>}
            </section>
            <section className="portal-panel customer-account-services">
              <div className="portal-panel-heading">
                <div><p className="section-eyebrow">ACCOUNT SERVICES</p><h2>More account information</h2></div>
              </div>
              <div className="customer-account-service-links">
                <Link to="/dashboard/billing">Billing & payments</Link>
                <Link to="/dashboard/documents">Documents</Link>
                <Link to="/dashboard/notifications">Notifications & activity</Link>
                <Link to="/dashboard/profile">Profile</Link>
              </div>
            </section>
            {!dashboard.applications.length && !dashboard.quotes.length && (
              <EmptyState title="Start your first application">Your submitted requests will appear here and remain subject to human review.</EmptyState>
            )}
          </>
        )}
        {!loading && !error && dashboard && section === "applications" && (
          <section className="portal-record-list">
            <h2>Box Office applications</h2>
            {dashboard.applications.length ? dashboard.applications.map((application) => {
              const customerStatus = getCustomerFacingBoxOfficeStatus(application);
              const clarificationOutstanding = hasOutstandingBoxOfficeClarification(application);
              const latestReviewerDecision = getLatestBoxOfficeReviewerDecision(application);
              const verificationStatuses = application.revenueStreams.map((stream) => stream.verificationStatus);
              const verification = verificationStatuses.includes("verified")
                ? "Some revenue verified by reviewer"
                : verificationStatuses.length ? "Awaiting reviewer verification" : "Not provided";
              const reviewerRequests = application.documents.filter((document) => document.status === "more_information_required");
              const premium =
                application.policy?.financialSnapshot ??
                application.riskBasedPremiumCalculations?.at(-1);
              return (
                <article className="portal-record-card" key={application.id}>
                  <div className="portal-record-top"><p className="section-eyebrow">{application.id}</p><span className="quote-status">{statusLabel(customerStatus)}</span></div>
                  <h3>{application.film.title}</h3>
                  <p>{application.applicant.company} · submitted {date(application.createdAt)}</p>
                  <p>Movie release date: {application.release?.theatricalDate ?? "Not provided"}</p>
                  <p>Revenue verification: {verification}</p>
                  {latestReviewerDecision && <p className="portal-review-request">Latest reviewer decision: {statusLabel(latestReviewerDecision.decision)} · {latestReviewerDecision.reason}</p>}
                  {premium && <dl className="portal-details">
                    <div><dt>{application.policy ? "Approved production budget" : "Production budget from application"}</dt><dd>{money(premium.approvedProductionBudgetRupees)}</dd></div>
                    <div><dt>Revenue threshold</dt><dd>{money(premium.revenueThresholdRupees)}</dd></div>
                    <div><dt>Insured limit</dt><dd>{money(premium.insuredLimitRupees)}</dd></div>
                    <div><dt>Total premium</dt><dd>{money(premium.totalPremiumRupees ?? premium.calculatedPremiumRupees)}</dd></div>
                  </dl>}
                  {!application.reviewOutcome && application.underwriting?.reviewerNotes?.length > 0 && <p className="portal-review-request">Reviewer note: {application.underwriting.reviewerNotes.at(-1).note}</p>}
                  {clarificationOutstanding && <p className="portal-review-request">The reviewer has requested additional information.</p>}
                  {reviewerRequests.map((document) => <p className="portal-review-request" key={document.id}>{document.label}: {document.reviewerNote || "Additional information requested."}</p>)}
                  <Link className="text-link" to={`/box-office/applications/${encodeURIComponent(application.id)}`}>
                    {clarificationOutstanding ? "Respond to clarification →" : "View application details →"}
                  </Link>
                </article>
              );
            }) : <EmptyState title="No Box Office applications">Applications submitted from your account will be listed here.</EmptyState>}
            <h2>Production quote requests</h2>
            {dashboard.quotes.length ? dashboard.quotes.map((quote) => (
              <article className="portal-record-card" key={quote.id}>
                <div className="portal-record-top"><p className="section-eyebrow">{quote.id}</p><span className="quote-status">{statusLabel(quote.status)}</span></div>
                <h3>{quote.inputs.productionTitle}</h3>
                <p>{quote.inputs.productionCompany} · {quote.inputs.plan?.name ?? quote.planSlug}</p>
                <p>Submitted {date(quote.createdAt)} · illustrative estimate {money(quote.premiumEstimate?.estimatedPremiumRupees)}</p>
                <Link className="text-link" to={`/quotes/${encodeURIComponent(quote.id)}`}>View quote details →</Link>
              </article>
            )) : <EmptyState title="No Production quote requests">Production quote requests submitted from your account will be listed here.</EmptyState>}
          </section>
        )}
        {!loading && !error && dashboard && section === "policies" && (
          <section className="portal-record-list">
            {dashboard.policies.length ? dashboard.policies.map((policy) => {
              const financial = policy.financialSnapshot ?? policy.snapshot?.financial;
              const terms = policy.policyTerms ?? policy.snapshot?.policyTerms;
              const billingRules = policy.billingRules ?? policy.snapshot?.billingRules;
              const billing = policy.billing ?? policy.payment ?? null;
              const acceptedStreams = Array.isArray(policy.acceptedRevenueStreams)
                ? policy.acceptedRevenueStreams
                : Array.isArray(policy.snapshot?.acceptedRevenueStreams)
                  ? policy.snapshot.acceptedRevenueStreams
                  : [];
              return <article className="portal-record-card policy-card" key={`${policy.product}-${policy.policyNumber}`}>
                <div className="portal-record-top"><p className="section-eyebrow">{policy.product} · {policy.policyNumber}</p><span className="quote-status">{statusLabel(policy.status)}</span></div>
                <h2>{policy.projectName}</h2>
                <dl className="portal-details policy-financial-summary">
                  <div><dt>Policy status</dt><dd>{statusLabel(policy.status)}</dd></div>
                  <div><dt>Approved production budget</dt><dd>{money(financial?.approvedProductionBudgetRupees ?? policy.approvedProductionBudgetRupees)}</dd></div>
                  <div><dt>Revenue threshold</dt><dd>{money(financial?.revenueThresholdRupees ?? policy.revenueThresholdRupees)}</dd></div>
                  <div><dt>Insured limit</dt><dd>{money(financial?.insuredLimitRupees ?? policy.insuredLimitRupees ?? policy.coverageLimitRupees)}</dd></div>
                  <div><dt>Base premium</dt><dd>{money(financial?.basePremiumRupees)} at {Number.isFinite(financial?.basePremiumRate) ? `${(financial.basePremiumRate * 100).toFixed(2)}%` : "rate unavailable"}</dd></div>
                  <div><dt>Risk loading</dt><dd>{money(financial?.riskLoadingPremiumRupees)} at {Number.isFinite(financial?.riskLoadingRate) ? `${(financial.riskLoadingRate * 100).toFixed(2)}%` : "rate unavailable"}</dd></div>
                  <div><dt>Total premium</dt><dd>{money(financial?.totalPremiumRupees ?? policy.premiumRupees ?? policy.premiumAmountRupees)}</dd></div>
                  <div><dt>Movie release date</dt><dd>{date(policy.movieReleaseDate)}</dd></div>
                  <div><dt>Policy issued</dt><dd>{date(policy.issuedAt)}</dd></div>
                  <div><dt>Coverage summary</dt><dd>{policy.coverageSummary || "Not provided in the policy record."}</dd></div>
                </dl>
                <details className="policy-details">
                  <summary>View policy details</summary>
                  <div className="policy-detail-content">
                  <h3>Coverage summary</h3>
                  <p>{policy.coverageSummary || "Coverage details not recorded."}</p>
                  <h3>Accepted revenue streams</h3>
                  <p>{acceptedStreams.length
                    ? acceptedStreams.map((stream) => typeof stream?.category === "string" ? stream.category.replaceAll("_", " ") : "Unspecified").join(", ")
                    : "None recorded"}.</p>
                  {terms && <><h3>Policy terms and exclusions · {terms.version}</h3>
                  {(Array.isArray(terms.terms) ? terms.terms : []).map((term, index) => <p key={term.heading ?? index}><strong>{term.heading ?? "Term"}:</strong> {term.text ?? "Not recorded"}</p>)}
                  {(Array.isArray(terms.exclusions) ? terms.exclusions : []).map((term, index) => <p key={term.heading ?? index}><strong>Exclusions — {term.heading ?? "Not recorded"}:</strong> {term.text ?? "Not recorded"}</p>)}
                  <p>Other terms requiring final definition: {(Array.isArray(terms.unresolvedTerms) ? terms.unresolvedTerms : []).map(({ term }) => term).filter(Boolean).join(", ") || "None recorded"}.</p></>}
                  </div>
                </details>
                <p className="field-help">This prototype policy record is active in the academic workflow and does not provide real insurance coverage.</p>
                {billingRules && <p>Payment status: {billing?.status ?? billingRules.status ?? "not configured"} · installments {billingRules.installments ?? "not configured"}{Number.isSafeInteger(billing?.remainingBalanceRupees) ? ` · remaining balance ${money(billing.remainingBalanceRupees)}` : ""}.</p>}
                <BillingControls policy={policy} onUpdated={loadDashboard} />
                <PolicyDocumentDownload policy={policy} />
                {policy.applicationId && <Link className="text-link" to={`/box-office/applications/${encodeURIComponent(policy.applicationId)}`}>View policy source record →</Link>}
              </article>;
            }) : <EmptyState title="No issued policies">Only policies explicitly recorded as issued appear here. Applications and quote requests do not create policies.</EmptyState>}
          </section>
        )}
        {!loading && !error && dashboard && section === "claims" && (
          <section className="portal-record-list">
            <h2>Submit a claim</h2>
            {claimConfirmation && <p className="invoice-success" role="status">{claimConfirmation}</p>}
            {claimError && <p className="form-error" role="alert">{claimError}</p>}
            {dashboard.policies.filter((policy) => policy.applicationId).length ? (
              <form className="auth-form portal-claim-form" onSubmit={submitClaim}>
                <p>Claims are submitted for authorized human review only. Evidence references are metadata; file upload and claim decisions are not available.</p>
                <label>Issued policy
                  <select required value={claimApplicationId} onChange={(event) => setClaimApplicationId(event.target.value)}>
                    <option value="">Select a policy</option>
                    {dashboard.policies.filter((policy) => policy.applicationId).map((policy) => <option key={policy.applicationId} value={policy.applicationId}>{policy.policyNumber} · {policy.projectName}</option>)}
                  </select>
                </label>
                <label>Incident date<input required type="date" value={claimIncidentDate} onChange={(event) => setClaimIncidentDate(event.target.value)} /></label>
                <label>Incident and loss details<textarea required minLength="10" maxLength="3000" value={claimDescription} onChange={(event) => setClaimDescription(event.target.value)} /></label>
                <label>Claimed amount (INR, optional)<input type="number" min="1" step="1" value={claimAmount} onChange={(event) => setClaimAmount(event.target.value)} /></label>
                <label>Evidence reference(s), one per line<textarea maxLength="2400" value={claimEvidenceReferences} onChange={(event) => setClaimEvidenceReferences(event.target.value)} /></label>
                <button className="detail-button" type="submit" disabled={submittingClaim}>{submittingClaim ? "Submitting…" : "Submit claim for review"}</button>
              </form>
            ) : <EmptyState title="No active policy">Only active policies can be used for future claim workflows. Prototype policy records issued for academic review do not provide real-world coverage.</EmptyState>}
            <h2>Claim status</h2>
            {dashboard.claims.length ? dashboard.claims.map((claim) => (
              <article className="portal-record-card" key={claim.id}>
                <div className="portal-record-top"><p className="section-eyebrow">{claim.id} · {claim.policyNumber}</p><span className="quote-status">{statusLabel(claim.status)}</span></div>
                <p>{claim.projectName} · submitted {date(claim.submittedAt)} · incident {date(claim.incidentDate)}</p>
                <p>{claim.description}</p>
                {claim.status === "paid" && <p className="invoice-success" role="status">Claim successful — simulated payout completed</p>}
                <p><strong>Eligibility:</strong> {claim.eligibility?.eligibilityDate || "Unavailable"} · {claim.eligibility?.reason || "Not recorded"}</p>
                {claim.calculation && <p><strong>Verified eligible revenue:</strong> {money(claim.calculation.verifiedEligibleRevenueRupees)} · threshold {money(claim.calculation.revenueThresholdRupees)} · insured limit {money(claim.calculation.insuredLimitRupees)} · payout {money(claim.calculation.payoutRupees)}</p>}
                {claim.payout && <p><strong>Payout status:</strong> {claim.payout.status.replaceAll("_", " ")}{claim.payout.reference ? ` · ${claim.payout.reference}` : ""}</p>}
                {claim.status === "paid" && <ClaimSettlementDownload claim={claim} />}
                {claim.revenueEvidence?.map((evidence) => <p key={evidence.id}><strong>Revenue evidence {evidence.receiptId || evidence.documentId}:</strong> {evidence.reviewStatus} {evidence.reviewReason ? `· ${evidence.reviewReason}` : ""}</p>)}
                {dashboard.policies.find((policy) => policy.applicationId === claim.applicationId)?.acceptedRevenueStreams?.length > 0 && !["paid", "rejected"].includes(claim.status) && (
                  <form className="auth-form" onSubmit={(event) => submitClaimEvidence(claim, event)}>
                    <h3>Submit revenue evidence</h3>
                    <label>Accepted policy revenue stream
                      <select required value={claimEvidenceDrafts[claim.id]?.policyRevenueStreamId ?? ""} onChange={(event) => setClaimEvidenceDrafts((current) => ({ ...current, [claim.id]: { ...current[claim.id], policyRevenueStreamId: event.target.value } }))}>
                        <option value="">Select a stream</option>
                        {dashboard.policies.find((policy) => policy.applicationId === claim.applicationId).acceptedRevenueStreams.map((stream) => <option key={stream.id} value={stream.id}>{stream.category.replaceAll("_", " ")}</option>)}
                      </select>
                    </label>
                    {["receiptId", "documentId", "evidenceReference", "territory", "counterparty"].map((field) => <label key={field}>{field.replaceAll(/([A-Z])/g, " $1")}
                      <input required={field !== "counterparty"} value={claimEvidenceDrafts[claim.id]?.[field] ?? ""} onChange={(event) => setClaimEvidenceDrafts((current) => ({ ...current, [claim.id]: { ...current[claim.id], [field]: event.target.value } }))} />
                    </label>)}
                    <label>Transaction date<input type="date" value={claimEvidenceDrafts[claim.id]?.transactionDate ?? ""} onChange={(event) => setClaimEvidenceDrafts((current) => ({ ...current, [claim.id]: { ...current[claim.id], transactionDate: event.target.value } }))} /></label>
                    {["grossAmount", "producerShareAmount", "deductionsAmount"].map((field) => <label key={field}>{field.replaceAll(/([A-Z])/g, " $1")} (INR)
                      <input required={field !== "deductionsAmount"} type="number" min="0" step="1" value={claimEvidenceDrafts[claim.id]?.[field] ?? ""} onChange={(event) => setClaimEvidenceDrafts((current) => ({ ...current, [claim.id]: { ...current[claim.id], [field]: event.target.value } }))} />
                    </label>)}
                    <button className="outline-link" type="submit" disabled={submittingEvidence === claim.id}>{submittingEvidence === claim.id ? "Submitting…" : "Submit revenue evidence"}</button>
                  </form>
                )}
                {claim.additionalInformationRequest && <p className="portal-review-request">Reviewer request: {claim.additionalInformationRequest}</p>}
                {claim.decision && <p>Decision: {statusLabel(claim.decision.status)} · {claim.decision.explanation || "No explanation recorded."}</p>}
                <ul className="portal-activity-list">{(claim.statusHistory ?? []).map((entry, index) => <li key={`${entry.occurredAt}-${index}`}><span className="portal-activity-dot" aria-hidden="true" /><div><strong>{statusLabel(entry.status)}</strong><span>{entry.reason} · {date(entry.occurredAt)}</span></div></li>)}</ul>
              </article>
            )) : <EmptyState title="No claims">Submitted claims and their recorded status history will appear here.</EmptyState>}
          </section>
        )}
        {!loading && !error && dashboard && section === "billing" && (
          <section className="portal-record-list">
            <p className="portal-prototype-notice">Simulated payments only. No real payment gateway or money movement is connected.</p>
            {dashboard.policies.filter((policy) => policy.applicationId).map((policy) => (
              <article className="portal-record-card" key={`billing-${policy.policyNumber}`}>
                <div className="portal-record-top"><p className="section-eyebrow">{policy.policyNumber} · {policy.projectName}</p><span className="quote-status">{policy.billing?.status ?? "unpaid"}</span></div>
                <BillingControls policy={policy} onUpdated={loadDashboard} />
              </article>
            ))}
            {!dashboard.policies.some((policy) => policy.applicationId) && <EmptyState title="No billing records">Billing records appear only for issued Box Office policies.</EmptyState>}
          </section>
        )}
        {!loading && !error && dashboard && section === "documents" && (
          <section className="portal-record-list">
            <p className="portal-prototype-notice">Application evidence is stored as reference metadata only; this prototype has no document upload, secure file store, or download endpoint.</p>
            {dashboard.documents.length ? dashboard.documents.map((document) => (
              <article className="portal-record-card" key={`${document.applicationId}-${document.documentId}`}>
                <div className="portal-record-top"><p className="section-eyebrow">{document.applicationId} · {document.projectName}</p><span className="quote-status">{statusLabel(document.status)}</span></div>
                <h3>{document.label}</h3>
                <p>Evidence reference: {document.evidenceReference}</p>
                {document.reviewerNote && <p>Reviewer note: {document.reviewerNote}</p>}
              </article>
            )) : <EmptyState title="No document references">Submitted application document references will appear here. References are not uploaded files.</EmptyState>}
          </section>
        )}
        {!loading && !error && dashboard && section === "notifications" && (
          <section className="portal-panel">
            <div className="portal-panel-heading"><h2>Notifications based on recorded events</h2></div>
            {dashboard.notifications.length ? (
              <ul className="portal-activity-list">{dashboard.notifications.map((activity) => <li key={activity.id}><span className="portal-activity-dot" aria-hidden="true" /><div><strong>{activity.description}</strong><span>{activity.projectName} · {date(activity.occurredAt)}</span></div></li>)}</ul>
            ) : <EmptyState title="No notifications">Notifications appear only for recorded submissions, reviewer requests, policy, payment, or claim events.</EmptyState>}
            <h2>Recent activity</h2>
            {dashboard.activity.length ? <ul className="portal-activity-list">{dashboard.activity.map((activity) => <li key={activity.id}><span className="portal-activity-dot" aria-hidden="true" /><div><strong>{activity.description}</strong><span>{activity.projectName} · {date(activity.occurredAt)}</span></div></li>)}</ul> : <EmptyState title="No recent activity">There are no recorded events for this account.</EmptyState>}
          </section>
        )}
        {!loading && !error && dashboard && section === "profile" && (
          <section className="portal-panel">
            <h2>Account details</h2>
            <dl className="portal-details">
              <div><dt>Name</dt><dd>{dashboard.user.displayName}</dd></div>
              <div><dt>Email</dt><dd>{dashboard.user.email}</dd></div>
              <div><dt>Phone</dt><dd>{dashboard.applications.at(-1)?.applicant?.phone ?? dashboard.quotes.at(-1)?.inputs?.applicantPhone ?? "Not provided"}</dd></div>
              <div><dt>Company</dt><dd>{dashboard.applications.at(-1)?.applicant?.company ?? dashboard.quotes.at(-1)?.inputs?.productionCompany ?? "Not provided"}</dd></div>
            </dl>
            <p className="field-help">Profile editing and password changes are not supported by the current account API. Customer accounts cannot assign reviewer or administrator roles.</p>
            <Link className="text-link" to="/quotes">View existing quote requests →</Link>
          </section>
        )}
      </main>
    </PageFrame>
  );
}

function ReviewerLoginPage({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const { user, setUser, authLoading } = useContext(AuthContext);
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const reviewerRoles = ["reviewer", "underwriter", "admin"];

  useEffect(() => {
    if (reviewerRoles.includes(user?.role)) {
      navigate("/reviewer/box-office", { replace: true });
    }
  }, [navigate, user]);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { user: authenticatedUser } = await apiRequest("auth/reviewer-login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setUser(authenticatedUser);
      navigate("/reviewer/box-office", { replace: true });
    } catch (requestError) {
      setError(
        requestError.status === 403
          ? "Reviewer access required. This account does not have reviewer permissions."
          : requestError.message,
      );
    } finally {
      setBusy(false);
    }
  }

  if (reviewerRoles.includes(user?.role)) {
    return <Navigate to="/reviewer/box-office" replace />;
  }

  return (
    <PageFrame onNotice={onNotice} onChooseProduct={onChooseProduct} menuOpen={menuOpen} setMenuOpen={setMenuOpen}>
      <main className="coverage-content account-content reviewer-auth-page">
        <div className="quote-page-heading">
          <p className="section-eyebrow">RESTRICTED REVIEWER AREA</p>
          <h1>Reviewer sign in</h1>
          <p className="coverage-lead">Use your operator-provisioned CineShield account. Reviewer access is not available through public registration.</p>
        </div>
        {authLoading && <p className="loading-message" role="status">Restoring your existing session…</p>}
        {!authLoading && user && !reviewerRoles.includes(user.role) && (
          <p className="portal-review-request" role="status">Signed in as {user.email}. Reviewer access is required; you may sign in with a separately provisioned reviewer account.</p>
        )}
        <section className="auth-panel" aria-labelledby="reviewer-login-title">
          <div className="auth-panel-heading">
            <h2 id="reviewer-login-title">Reviewer account</h2>
          </div>
          <form className="auth-form" onSubmit={submit}>
            <label>Email address
              <input type="email" autoComplete="username" maxLength="254" required value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <label>Password
              <input type="password" autoComplete="current-password" maxLength="200" required value={password} onChange={(event) => setPassword(event.target.value)} />
            </label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="detail-button" type="submit" disabled={busy || authLoading}>
              {busy ? "Verifying reviewer access…" : "Sign in as reviewer"}
            </button>
          </form>
          <p className="field-help">Customer credentials cannot access reviewer tools. This sign-in page does not create accounts.</p>
          <Link className="text-link" to="/reviewer/register">Create reviewer account</Link>
        </section>
      </main>
    </PageFrame>
  );
}

function ReviewerRegisterPage({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const { setUser, authLoading } = useContext(AuthContext);
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [registrationKey, setRegistrationKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    const passwordCategories = [
      /[a-z]/.test(password),
      /[A-Z]/.test(password),
      /\d/.test(password),
      /[^A-Za-z0-9]/.test(password),
    ];
    if (password.length < 12 || passwordCategories.filter(Boolean).length < 3) {
      setError("Use at least 12 characters and include at least three of lowercase, uppercase, number, and symbol.");
      return;
    }
    setBusy(true);
    try {
      const { user } = await apiRequest("auth/reviewer-register", {
        method: "POST",
        body: JSON.stringify({ name, email, password, registrationKey }),
      });
      setUser(user);
      onNotice("Reviewer account created for local development.");
      navigate("/reviewer/box-office", { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageFrame onNotice={onNotice} onChooseProduct={onChooseProduct} menuOpen={menuOpen} setMenuOpen={setMenuOpen}>
      <main className="coverage-content account-content reviewer-auth-page">
        <div className="quote-page-heading">
          <p className="section-eyebrow">LOCAL DEVELOPMENT ONLY</p>
          <h1>Create reviewer account</h1>
          <p className="coverage-lead">Reviewer registration is restricted to local development/testing. It is not available through public customer registration and requires the private key configured for the backend.</p>
        </div>
        <p className="portal-prototype-notice">Keep the reviewer registration key private. Registration is only enabled when the backend is explicitly configured for development. Disable it after creating your account.</p>
        <section className="auth-panel" aria-labelledby="reviewer-register-title">
          <div className="auth-panel-heading">
            <h2 id="reviewer-register-title">Reviewer account details</h2>
          </div>
          <form className="auth-form" onSubmit={submit}>
            <label>Full name
              <input autoComplete="name" minLength="2" maxLength="100" required value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label>Email address
              <input type="email" autoComplete="email" maxLength="254" required value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <label>Password
              <input type="password" autoComplete="new-password" minLength="12" maxLength="200" required value={password} onChange={(event) => setPassword(event.target.value)} />
              <span className="field-help">At least 12 characters and at least three character types: lowercase, uppercase, number, symbol.</span>
            </label>
            <label>Confirm password
              <input type="password" autoComplete="new-password" minLength="12" maxLength="200" required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
            </label>
            <label>Reviewer registration key
              <input type="password" autoComplete="off" maxLength="512" required value={registrationKey} onChange={(event) => setRegistrationKey(event.target.value)} />
            </label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="detail-button" type="submit" disabled={busy || authLoading}>
              {busy ? "Creating reviewer account…" : "Create reviewer account"}
            </button>
          </form>
          <p className="reviewer-auth-secondary">Already have a reviewer account? <Link className="reviewer-auth-link" to="/reviewer/login">Sign in</Link></p>
        </section>
      </main>
    </PageFrame>
  );
}

function ReviewerClaimsPage({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const [claims, setClaims] = useState([]);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [approvedPayoutAmounts, setApprovedPayoutAmounts] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState("");

  async function loadClaims() {
    setLoading(true);
    setError("");
    try {
      const result = await apiRequest("reviewer/box-office/claims");
      if (!Array.isArray(result.claims)) {
        throw new Error("The server returned an invalid claims response.");
      }
      setClaims(result.claims);
    } catch (requestError) {
      setClaims([]);
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadClaims(); }, []);

  const money = (amount, currency = "INR") =>
    Number.isFinite(amount) && amount >= 0
      ? `${amount.toLocaleString()} ${currency}`
      : "Not provided";
  const date = (value) =>
    typeof value === "string" && !Number.isNaN(Date.parse(value))
      ? new Date(value).toLocaleDateString()
      : "Not provided";

  async function review(claim, decision, evidenceId, reference, approvedPayoutAmountRupees) {
    if (reason.trim().length < 5) {
      setError("Provide a reviewer reason of at least 5 characters.");
      return;
    }
    if (decision === "approved") {
      const amount = Number(approvedPayoutAmountRupees);
      if (
        approvedPayoutAmountRupees === "" ||
        approvedPayoutAmountRupees === undefined ||
        !Number.isFinite(amount) ||
        amount < 0
      ) {
        setError("Enter a finite, non-negative reviewer-approved simulated payout amount.");
        return;
      }
    }
    setSaving(`${claim.id}-${decision}`);
    setError("");
    try {
      await apiRequest(`reviewer/box-office/applications/${encodeURIComponent(claim.applicationId)}/claims/${encodeURIComponent(claim.id)}`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          reason,
          evidenceId,
          reference,
          approvedPayoutAmountRupees:
            decision === "approved" ? Number(approvedPayoutAmountRupees) : undefined,
        }),
      });
      setReason("");
      onNotice("Claim review action was persisted.");
      await loadClaims();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving("");
    }
  }

  return (
    <PageFrame onNotice={onNotice} onChooseProduct={onChooseProduct} menuOpen={menuOpen} setMenuOpen={setMenuOpen}>
      <main className="coverage-content customer-portal">
        <header className="portal-heading reviewer-claims-heading"><p className="section-eyebrow">CLAIMS REVIEW</p><h1>Claims and simulated payouts</h1><p className="coverage-lead">Review customer-submitted claims, evidence references, and simulated payout decisions.</p></header>
        {error && <p className="form-error" role="alert">{error}</p>}
        {error && !loading && <button className="outline-link" type="button" onClick={loadClaims}>Retry</button>}
        {loading ? <p className="loading-message" role="status">Loading claims…</p> : claims.length === 0 && !error ? (
          <section className="portal-empty-state reviewer-claims-empty" aria-labelledby="claims-empty-title">
            <div className="reviewer-claims-empty-icon" aria-hidden="true">✓</div>
            <h2 id="claims-empty-title">No claims to review</h2>
            <p>Customer-submitted claims will appear here once they are submitted.</p>
            <Link className="outline-link" to="/reviewer/box-office">Back to reviewer queue</Link>
          </section>
        ) : claims.map((claim) => (
          <article className="portal-record-card" key={claim.id}>
            <div className="portal-record-top"><p className="section-eyebrow">{claim.id ?? "Claim"} · {claim.policyNumber ?? "Policy number not provided"}</p><span className="quote-status">{claim.status === "paid" ? "Paid — simulated payout completed" : typeof claim.status === "string" ? claim.status.replaceAll("_", " ") : "Status unavailable"}</span></div>
            <p><strong>Production:</strong> {claim.projectName} · <strong>Claimant:</strong> {claim.claimant}</p>
            <p><strong>Incident:</strong> {date(claim.incidentDate)} · <strong>Claimed amount:</strong> {claim.claimedAmountRupees === null ? "Not provided" : money(claim.claimedAmountRupees)} · <strong>Submitted:</strong> {date(claim.submittedAt)}</p>
            <h2>{claim.description}</h2>
            <p><strong>Evidence references:</strong> {claim.evidenceReferences?.length ? claim.evidenceReferences.join(", ") : "None provided"}</p>
            <div className="reviewer-claim-summary">
              <span>Eligibility<strong>{claim.eligibility?.eligibilityDate || "Unavailable"}</strong></span>
              <span>Verified eligible revenue<strong>{claim.calculation?.verifiedEligibleRevenueRupees ?? "Not calculated"}</strong></span>
              <span>{claim.status === "paid" ? "Final approved payout" : "Calculated payout"}<strong>{claim.payout?.amountRupees ?? "Not calculated"}</strong></span>
            </div>
            {claim.status === "paid" && <p><strong>Simulated payout reference:</strong> {claim.payout?.reference || "Not recorded"}{claim.settlementDocument?.documentReference ? ` · Settlement statement ${claim.settlementDocument.documentReference}` : ""}</p>}
            {(claim.revenueEvidence ?? []).map((evidence) => <div className="reviewer-action-row" key={evidence.id}><span>{evidence.receiptId || evidence.documentId} · {evidence.reviewStatus}</span><button className="outline-link" type="button" disabled={Boolean(saving)} onClick={() => review(claim, "accepted", evidence.id)}>Accept evidence</button><button className="outline-link" type="button" disabled={Boolean(saving)} onClick={() => review(claim, "rejected", evidence.id)}>Reject evidence</button></div>)}
            {claim.status === "paid" ? (
              <p className="invoice-success" role="status">Paid — simulated payout completed · final amount {money(claim.payout?.amountRupees)} · reference {claim.payout?.reference || "Not recorded"}</p>
            ) : (
              <>
                <label className="reviewer-claim-reason">Reviewer-approved simulated payout (INR)
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={approvedPayoutAmounts[claim.id] ?? String(claim.payout?.amountRupees ?? claim.calculation?.payoutRupees ?? "")}
                    onChange={(event) => setApprovedPayoutAmounts((current) => ({ ...current, [claim.id]: event.target.value }))}
                  />
                  <span className="field-help">Academic simulation only; this amount is not a real insurance payment and is not limited by the customer&apos;s claimed amount or policy insured limit.</span>
                </label>
                <label className="reviewer-claim-reason">Reviewer rationale for the next action
                  <textarea required minLength="5" maxLength="1000" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Explain the evidence or claim decision." />
                  {reason.length > 0 && reason.trim().length < 5 && <span className="form-error">Use at least 5 characters.</span>}
                </label>
                <div className="reviewer-action-row">
                  <button className="outline-link" type="button" disabled={Boolean(saving)} onClick={() => review(claim, "evidence_required")}>Request evidence</button>
                  <button className="outline-link" type="button" disabled={Boolean(saving)} onClick={() => review(claim, "approved", undefined, undefined, approvedPayoutAmounts[claim.id] ?? claim.payout?.amountRupees ?? claim.calculation?.payoutRupees)}>Approve and set simulated payout</button>
                  <button className="outline-link" type="button" disabled={Boolean(saving)} onClick={() => review(claim, "rejected")}>Reject claim</button>
                  {claim.payout?.status === "pending" && <button className="detail-button" type="button" disabled={Boolean(saving)} onClick={() => review(claim, "paid", undefined, `SIM-PAYOUT-${claim.id}`)}>Mark simulated payout paid</button>}
                </div>
              </>
            )}
          </article>
        ))}
      </main>
    </PageFrame>
  );
}

function ReviewerPortalPage({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const { applicationId } = useParams();
  const automaticRiskAssessmentSignature = useRef("");
  const riskAssessmentRequestId = useRef(0);
  const { user, authLoading } = useContext(AuthContext);
  const [applications, setApplications] = useState([]);
  const [application, setApplication] = useState(null);
  const [reason, setReason] = useState("");
  const [acceptedAmounts, setAcceptedAmounts] = useState({});
  const [activeReviewSection, setActiveReviewSection] = useState("submission");
  const [riskAnalysis, setRiskAnalysis] = useState(null);
  const [riskAnalysisError, setRiskAnalysisError] = useState("");
  const [riskAnalysisLoading, setRiskAnalysisLoading] = useState(false);
  const [riskPremiumCalculation, setRiskPremiumCalculation] = useState(null);
  const [riskPremiumError, setRiskPremiumError] = useState("");
  const [riskPremiumLoading, setRiskPremiumLoading] = useState(false);
  const [tmdbSearches, setTmdbSearches] = useState({});
  const [confirmedPeople, setConfirmedPeople] = useState({});
  const [directorExperienceStatus, setDirectorExperienceStatus] = useState("UNKNOWN");
  const [confirmedProductionCompany, setConfirmedProductionCompany] = useState(null);
  const [comparableSearchQuery, setComparableSearchQuery] = useState("");
  const [confirmedComparableFilms, setConfirmedComparableFilms] = useState([]);
  const [applicationSearch, setApplicationSearch] = useState("");
  const [applicationStatusFilter, setApplicationStatusFilter] = useState("all");
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [policyAlreadyIssued, setPolicyAlreadyIssued] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      if (applicationId) {
        setApplication(null);
        setPolicyAlreadyIssued(false);
        setRiskAnalysis(null);
        setRiskAnalysisError("");
        setRiskPremiumCalculation(null);
        setRiskPremiumError("");
        setTmdbSearches({});
        setConfirmedPeople({});
        setDirectorExperienceStatus("UNKNOWN");
        setConfirmedProductionCompany(null);
        setComparableSearchQuery("");
        setConfirmedComparableFilms([]);
        const result = await apiRequest(
          `reviewer/box-office/applications/${encodeURIComponent(applicationId)}`,
        );
        setApplication(result.application);
        setPolicyAlreadyIssued(Boolean(result.application.policy));
      } else {
        setApplication(null);
        const result = await apiRequest("underwriting/box-office/applications");
        setApplications(result.applications);
      }

    } catch (requestError) {
      setError(requestError);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setActiveReviewSection("submission");
    if (authLoading || !user) return;
    if (!["reviewer", "underwriter", "admin"].includes(user.role)) {
      setError(Object.assign(new Error("Reviewer access required."), { status: 403 }));
      setLoading(false);
      return;
    }
    load();
  }, [applicationId, authLoading, user]);

  async function recordRevenueDecision(stream, decision) {
    setSaving(true);
    setError(null);
    try {
      const body = {
        revenueEntryId: stream.id,
        decision,
        reviewerNote: reason,
      };
      if (decision === "accepted") {
        const amount = acceptedAmounts[stream.id];
        body.acceptedNetRevenueRupees =
          amount === undefined || amount === ""
            ? stream.declaredNetProducerRevenue
            : Number(amount);
      }
      const result = await apiRequest(
        `underwriting/box-office/applications/${encodeURIComponent(application.id)}`,
        { method: "PATCH", body: JSON.stringify(body) },
      );
      setApplication(result.application);
      setPolicyAlreadyIssued(Boolean(result.alreadyIssued));
      setRiskAnalysis(null);
      setRiskAnalysisError("");
      setRiskPremiumCalculation(null);
      setRiskPremiumError("");
      setReason("");
    } catch (requestError) {
      setError(requestError);
    } finally {
      setSaving(false);
    }
  }

  async function recordApplicationDecision(decision) {
    setSaving(true);
    setError(null);
    try {
      const result = await apiRequest(
        `reviewer/box-office/applications/${encodeURIComponent(application.id)}/decision`,
        {
          method: "POST",
          body: JSON.stringify({ decision, reason }),
        },
      );
      setApplication(result.application);
      setReason("");
      await onNotice(result.policyIssued
        ? result.alreadyIssued
          ? "This prototype policy was already issued and is active in the academic workflow."
          : "Approval recorded and active prototype policy issued. No real-world coverage was activated or payment processed."
        : "Reviewer action recorded. No policy or payment was created.");
    } catch (requestError) {
      setError(requestError);
    } finally {
      setSaving(false);
    }
  }

  async function runRiskAnalysis() {
    if (!application) return;
    const requestId = ++riskAssessmentRequestId.current;
    setRiskAnalysisLoading(true);
    setRiskAnalysisError("");
    setRiskAnalysis(null);
    setRiskPremiumCalculation(null);
    setRiskPremiumError("");
    try {
      const input = createCommercialRiskInput(
        application,
        Object.values(confirmedPeople),
        confirmedComparableFilms,
        confirmedProductionCompany,
        directorExperienceStatus,
      );
      const result = await apiRequest("risk-analysis", {
        method: "POST",
        body: JSON.stringify(input),
      });
      if (riskAssessmentRequestId.current === requestId) {
        setRiskAnalysis(result);
        if (result.savedAssessment) {
          setApplication((current) => current && current.id === result.applicationId
            ? {
                ...current,
                riskAssessments: [
                  ...(current.riskAssessments ?? []),
                  result.savedAssessment,
                ],
              }
            : current);
        }
      }
    } catch (requestError) {
      if (riskAssessmentRequestId.current === requestId) {
        setRiskAnalysisError(requestError.message);
      }
    } finally {
      if (riskAssessmentRequestId.current === requestId) {
        setRiskAnalysisLoading(false);
      }
    }
  }

  async function calculateRiskPremium() {
    if (!application || !savedRiskAssessment) return;
    setRiskPremiumLoading(true);
    setRiskPremiumError("");
    setRiskPremiumCalculation(null);
    try {
      const result = await apiRequest(
        `underwriting/box-office/applications/${encodeURIComponent(application.id)}/risk-premium`,
        {
          method: "POST",
          body: JSON.stringify({}),
        },
      );
      setRiskPremiumCalculation(result.premiumCalculation);
      try {
        const refreshed = await apiRequest(
          `reviewer/box-office/applications/${encodeURIComponent(application.id)}`,
        );
        setApplication(refreshed.application);
      } catch {
        setRiskPremiumError(
          "The calculation response was received, but saved history could not be refreshed. Reload the application to verify its history.",
        );
      }
    } catch (requestError) {
      setRiskPremiumError(requestError.message);
    } finally {
      setRiskPremiumLoading(false);
    }
  }

  const personTargets = application
    ? [
        ...(application.film.directorName
          ? [{ key: "director", role: "director", name: application.film.directorName }]
          : []),
        ...(application.film.producerNames ?? []).map((name, index) => ({
          key: `producer-${index}`,
          role: "producer",
          name,
        })),
        ...(application.film.castNames ?? []).map((name, index) => ({
          key: `cast-${index}`,
          role: "cast",
          name,
        })),
      ]
    : [];

  async function searchTmdbPerson(target) {
    setTmdbSearches((current) => ({
      ...current,
      [target.key]: { loading: true, error: "", results: [] },
    }));
    try {
      const result = await apiRequest(
        `tmdb/people/search?query=${encodeURIComponent(target.name)}`,
      );
      setTmdbSearches((current) => ({
        ...current,
        [target.key]: { loading: false, error: "", results: result.results },
      }));
    } catch (requestError) {
      setTmdbSearches((current) => ({
        ...current,
        [target.key]: { loading: false, error: requestError.message, results: [] },
      }));
    }
  }

  async function searchTmdbCompany(name) {
    setTmdbSearches((current) => ({
      ...current,
      productionCompany: { loading: true, error: "", results: [] },
    }));
    try {
      const result = await apiRequest(
        `tmdb/companies/search?query=${encodeURIComponent(name)}`,
      );
      setTmdbSearches((current) => ({
        ...current,
        productionCompany: { loading: false, error: "", results: result.results },
      }));
    } catch (requestError) {
      setTmdbSearches((current) => ({
        ...current,
        productionCompany: {
          loading: false,
          error: requestError.message,
          results: [],
        },
      }));
    }
  }

  async function searchTmdbMovies(key, query) {
    setTmdbSearches((current) => ({
      ...current,
      [key]: { loading: true, error: "", results: [] },
    }));
    try {
      const result = await apiRequest(
        `tmdb/movies/search?query=${encodeURIComponent(query)}`,
      );
      setTmdbSearches((current) => ({
        ...current,
        [key]: { loading: false, error: "", results: result.results },
      }));
    } catch (requestError) {
      setTmdbSearches((current) => ({
        ...current,
        [key]: { loading: false, error: requestError.message, results: [] },
      }));
    }
  }

  async function loadTmdbMovieDetails(movieId) {
    const result = await apiRequest(`tmdb/movies/${movieId}`);
    return result.movie;
  }

  async function confirmComparableFilm(movie) {
    if (
      confirmedComparableFilms.length >= 5 ||
      confirmedComparableFilms.some(({ id }) => id === movie.id)
    ) {
      return;
    }

    try {
      const details = await loadTmdbMovieDetails(movie.id);
      setConfirmedComparableFilms((current) =>
        current.length < 5 && !current.some(({ id }) => id === details.id)
          ? [...current, details]
          : current,
      );
    } catch (requestError) {
      setTmdbSearches((current) => ({
        ...current,
        comparables: { ...current.comparables, error: requestError.message },
      }));
    }
  }

  useEffect(() => {
    if (activeReviewSection !== "risk" || !application) return;
    for (const target of personTargets) {
      if (!tmdbSearches[target.key]) void searchTmdbPerson(target);
    }
    const companyName = application.film.productionCompany?.trim();
    if (companyName && !tmdbSearches.productionCompany) {
      void searchTmdbCompany(companyName);
    }
  }, [activeReviewSection, application, tmdbSearches]);

  useEffect(() => {
    if (
      activeReviewSection !== "risk" ||
      !application
    ) {
      return;
    }
    const signature = JSON.stringify({
      applicationId: application.id,
      insuredFilm: application.film,
      proposedReleaseDate: application.release?.theatricalDate,
      verifiedEligibleRevenueRupees: application.verifiedEligibleRevenueRupees,
      confirmedPeople: Object.values(confirmedPeople),
      directorExperienceStatus,
      confirmedProductionCompany,
      comparableMovieIds: confirmedComparableFilms.map(({ id }) => id),
    });
    if (automaticRiskAssessmentSignature.current === signature) return;
    automaticRiskAssessmentSignature.current = signature;
    void runRiskAnalysis();
  }, [
    activeReviewSection,
    application,
    confirmedPeople,
    directorExperienceStatus,
    confirmedProductionCompany,
    confirmedComparableFilms,
  ]);

  const money = (value, currency) =>
    Number.isSafeInteger(value) ? formatOptionalMoney(value, currency) : "Not provided";
  const premiumMoney = (value, currency = "INR") =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  const previousMoviePerformance = riskAnalysis
    ? getPreviousMoviePerformance(riskAnalysis)
    : [];
  const historicalPerformanceSummary = riskAnalysis
    ? summarizeHistoricalPerformance(riskAnalysis, previousMoviePerformance)
    : null;
  const savedRiskAssessment = application?.riskAssessments?.at(-1) ?? null;
  const hasPremiumBreakdown = (calculation) =>
    Boolean(
      calculation &&
      calculation.riskAssessment &&
      Number.isFinite(calculation.riskAssessment.riskScore) &&
      typeof calculation.riskAssessment.riskCategory === "string" &&
      Number.isSafeInteger(calculation.approvedProductionBudgetRupees) &&
      Number.isSafeInteger(calculation.revenueThresholdRupees) &&
      Number.isSafeInteger(calculation.insuredLimitRupees) &&
      Number.isSafeInteger(calculation.basePremiumRupees) &&
      Number.isFinite(calculation.basePremiumRate) &&
      Number.isSafeInteger(calculation.riskLoadingPremiumRupees) &&
      Number.isFinite(calculation.riskLoadingRate) &&
      Number.isSafeInteger(calculation.totalPremiumRupees) &&
      calculation.calculationBreakdown &&
      Number.isFinite(calculation.calculationBreakdown.result),
    );
  const riskAssessed =
    savedRiskAssessment?.assessmentStatus === "ASSESSED" &&
    Number.isFinite(savedRiskAssessment.riskScore) &&
    Boolean(savedRiskAssessment.riskCategory);
  const latestSavedPremium =
    application?.riskBasedPremiumCalculations?.at(-1) ?? null;
  const activeRiskPremiumCalculation =
    riskPremiumCalculation ??
    (latestSavedPremium?.riskAssessment?.id === savedRiskAssessment?.id
      ? latestSavedPremium
      : null);
  const riskConclusion = riskAnalysis
    ? getRiskConclusionAndReviewerGuidance(riskAnalysis, application)
    : null;
  const historicalComparisonsByMovie = new Map();
  for (const comparison of riskAnalysis?.datasetFinancialAnalysis?.performanceComparisons ?? []) {
    const comparisons = historicalComparisonsByMovie.get(comparison.movieId) ?? [];
    comparisons.push(comparison);
    historicalComparisonsByMovie.set(comparison.movieId, comparisons);
  }
  const date = (value) =>
    typeof value === "string" && !Number.isNaN(Date.parse(value))
      ? new Date(value).toLocaleString()
      : "Not provided";
  const applicationHistory = application
    ? [
        ...(application.reviewDecisions ?? []).map((decision, index) => ({
          id: `review-${decision.occurredAt}-${index}`,
          kind: "reviewer",
          label: `Reviewer decision · ${boxOfficeApplicationStatusLabel(decision.decision)}`,
          message: decision.reason,
          occurredAt: decision.occurredAt,
          reviewerId: decision.reviewerId,
        })),
        ...(application.customerResponses ?? []).map((customerResponse, index) => ({
          ...customerResponse,
          id: `customer-response-${customerResponse.submittedAt}-${index}`,
          kind: "customer",
          label: "Customer clarification response",
          message: customerResponse.message,
          occurredAt: customerResponse.submittedAt,
        })),
      ].sort((left, right) => new Date(left.occurredAt) - new Date(right.occurredAt))
    : [];
  const reviewTabs = [
    ["submission", "Submission"],
    ["coverage", "Coverage & Exposure"],
    ["revenue", "Revenue & Evidence"],
    ["risk", "Risk Assessment"],
    ["decision", "Decision & History"],
  ];
  const closedApplication = (item) =>
    Boolean(item.policy) ||
    ["withdrawn", "declined"].includes(item.status) ||
    ["approved", "rejected"].includes(item.reviewOutcome?.decision);
  const outstandingRequirements = applications.flatMap((item) => {
    const pendingDocuments = (item.documents ?? []).filter(
      (document) =>
        document.mandatory &&
        !["verified"].includes(document.status),
    );
    const clarificationEntries = (item.revenueStreams ?? []).filter(
      (stream) => stream.acceptanceStatus === "needs_clarification",
    );
    return [
      ...pendingDocuments.map((document) => ({
        id: `${item.id}-${document.id}`,
        application: item,
        label: document.label,
        note: document.reviewerNote,
      })),
      ...clarificationEntries.map((stream) => ({
        id: `${item.id}-${stream.id}`,
        application: item,
        label: `Revenue clarification: ${stream.category.replaceAll("_", " ")}`,
        note: stream.reviewHistory?.at(-1)?.reason,
      })),
    ];
  });
  const recentReviews = applications.flatMap((item) =>
    (item.reviewDecisions ?? []).map((decision, index) => ({
      ...decision,
      id: `${item.id}-${decision.occurredAt}-${index}`,
      application: item,
    })),
  ).sort((left, right) => new Date(right.occurredAt) - new Date(left.occurredAt)).slice(0, 8);
  const reviewerNotifications = applications.flatMap((item) =>
    (item.auditEvents ?? [])
      .filter((event) =>
        [
          "customer_underwriting_response_submitted",
          "document_reference_submitted",
          "release_date_change_requested",
        ].includes(event.type),
      )
      .map((event) => ({
        ...event,
        application: item,
        id: event.id ?? `${item.id}-${event.occurredAt}`,
      })),
  ).sort((left, right) => new Date(right.occurredAt) - new Date(left.occurredAt)).slice(0, 8);
  const recentlyReviewedApplications = Array.from(
    new Map(
      recentReviews.map((review) => [review.application.id, review.application]),
    ).values(),
  ).slice(0, 5);
  const workQueue = applications.filter((item) => !closedApplication(item));
  const matchingApplications = applications
    .filter((item) => !closedApplication(item))
    .filter((item) => applicationStatusFilter === "all" || item.status === applicationStatusFilter)
    .filter((item) => {
      const query = applicationSearch.trim().toLowerCase();
      return !query || [
        item.id,
        item.film?.title,
        item.applicant?.name,
        item.applicant?.email,
        item.applicant?.company,
      ].some((value) => String(value ?? "").toLowerCase().includes(query));
    })
    .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));
  if (!authLoading && !user) {
    return <Navigate to="/reviewer/login" replace state={{ from: location.pathname }} />;
  }
  return (
    <PageFrame onNotice={onNotice} onChooseProduct={onChooseProduct} menuOpen={menuOpen} setMenuOpen={setMenuOpen}>
      <main className="coverage-content account-content reviewer-portal">
        <header className="reviewer-portal-heading">
          <div>
            <p className="section-eyebrow">RESTRICTED REVIEWER AREA</p>
            <h1>{application ? `Review ${application.id}` : "Box Office reviewer portal"}</h1>
            <p className="coverage-lead">Authorized reviewers assess each submission and record a reasoned decision. Approval creates an active prototype policy record, but does not create real-world insurance coverage or authorize payment.</p>
          </div>
          <span className="reviewer-portal-badge">REVIEWER WORKSPACE</span>
        </header>
        {!loading && error && (
          <div className="portal-error">
            <p className="form-error" role="alert">{error.message}</p>
            {error.status === 401 && !user ? (
              authLoading ? <p>Checking your account…</p> : <AuthPanel onAuthenticated={load} />
            ) : error.status === 403 ? (
              <p>Reviewer access must be provisioned by an operator; public registration cannot grant reviewer privileges.</p>
            ) : (
              <button className="outline-link" type="button" onClick={load}>Retry</button>
            )}
          </div>
        )}
        {loading && <p className="loading-message" role="status">Loading reviewer records…</p>}
        {!loading && !error && application?.policy && (
          <section className="portal-record-card policy-issued-success" aria-labelledby="policy-issued-heading" id="issued-policy-details">
            <p className="section-eyebrow">PROTOTYPE POLICY RECORD</p>
            <div className="policy-issued-success-icon" aria-hidden="true">✓</div>
            <h2 id="policy-issued-heading">Policy successfully issued</h2>
            <p className="coverage-lead">The application has been approved and the prototype policy is now active.</p>
            <p className="field-help">{policyAlreadyIssued ? "This policy has already been issued." : "The policy was issued just now."} It is active in the academic workflow, but does not represent a real insurance contract, real-world coverage, or processed payment.</p>
            <dl className="portal-details">
              <div><dt>Policy number</dt><dd>{application.policy.policyNumber ?? application.policy.id}</dd></div>
              <div><dt>Film title</dt><dd>{application.film.title}</dd></div>
              <div><dt>Policy status</dt><dd>{application.policy.status === "active" ? "Active" : application.policy.status}</dd></div>
              <div><dt>Approved production budget</dt><dd>{money(application.policy.financialSnapshot?.approvedProductionBudgetRupees)}</dd></div>
              <div><dt>Revenue threshold</dt><dd>{money(application.policy.financialSnapshot?.revenueThresholdRupees)}</dd></div>
              <div><dt>Insured limit</dt><dd>{money(application.policy.financialSnapshot?.insuredLimitRupees)}</dd></div>
              <div><dt>Total premium</dt><dd>{money(application.policy.financialSnapshot?.totalPremiumRupees)}</dd></div>
              <div><dt>Issuance date</dt><dd>{date(application.policy.issuedAt)}</dd></div>
              <div><dt>Reviewer decision</dt><dd>{application.reviewOutcome?.decision ?? "approved"}{application.reviewOutcome?.reviewerId ? ` by ${application.reviewOutcome.reviewerId}` : ""}</dd></div>
            </dl>
            <div className="reviewer-action-row">
              <a className="outline-link" href="#issued-policy-details">View policy details</a>
              <Link className="outline-link" to="/reviewer/box-office">Back to reviewer queue</Link>
            </div>
          </section>
        )}
        {!loading && !error && !applicationId && (
          <div className="reviewer-workbench">
            <section className="reviewer-workload" aria-label="Reviewer workload summary">
              {[
                ["Open submissions", workQueue.length],
                ["Total applications", applications.length],
                ["Outstanding requirements", outstandingRequirements.length],
                ["Recently reviewed", recentlyReviewedApplications.length],
              ].map(([label, count]) => (
                <article className="reviewer-workload-card" key={label}>
                  <span>{label}</span>
                  <strong>{count}</strong>
                </article>
              ))}
            </section>

            <section className="reviewer-workbench-panel">
              <div className="reviewer-section-heading">
                <div><p className="section-eyebrow">MY WORK QUEUE / APPLICATIONS</p><h2>Underwriting submissions</h2></div>
                <span>{matchingApplications.length} shown · {workQueue.length} open</span>
              </div>
              <div className="reviewer-queue-controls">
                <label>Search applications
                  <input type="search" value={applicationSearch} onChange={(event) => setApplicationSearch(event.target.value)} placeholder="ID, production or applicant" />
                </label>
                <label>Filter by status
                  <select value={applicationStatusFilter} onChange={(event) => setApplicationStatusFilter(event.target.value)}>
                    <option value="all">All open statuses</option>
                    {[...new Set(workQueue.map((item) => item.status))].sort().map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}
                  </select>
                </label>
              </div>
              {matchingApplications.length ? (
                <div className="reviewer-queue-table-wrap">
                  <table className="reviewer-queue-table">
                    <thead><tr><th>Application</th><th>Production</th><th>Applicant</th><th>Submitted</th><th>Status</th><th>Completeness</th><th><span className="visually-hidden">Action</span></th></tr></thead>
                    <tbody>{matchingApplications.map((item) => {
                      const mandatoryDocuments = (item.documents ?? []).filter(({ mandatory }) => mandatory);
                      const completeDocuments = mandatoryDocuments.filter(({ status }) => status === "verified").length;
                      const completeness = mandatoryDocuments.length
                        ? `${completeDocuments}/${mandatoryDocuments.length} required documents verified`
                        : "Requirements not recorded";
                      return (
                        <tr key={item.id}>
                          <td><strong>{item.id}</strong></td>
                          <td>{item.film.title}</td>
                          <td>{item.applicant.name}<small>{item.applicant.email}</small></td>
                          <td>{date(item.createdAt)}</td>
                          <td><span className={`reviewer-status-badge${item.status === "customer_response_received" ? " response-received" : ""}`}>{boxOfficeApplicationStatusLabel(item.status)}</span></td>
                          <td>{completeness}</td>
                          <td><Link className="reviewer-open-action" to={`/reviewer/box-office/${encodeURIComponent(item.id)}`}>Open review</Link></td>
                        </tr>
                      );
                    })}</tbody>
                  </table>
                </div>
              ) : (
                <div className="reviewer-empty-state"><h3>No matching open applications</h3><p>Try changing the status filter or search. Closed applications remain in recently reviewed history when recorded.</p></div>
              )}
            </section>

            <div className="reviewer-workbench-secondary">
              <section className="reviewer-workbench-panel">
                <div className="reviewer-section-heading"><div><p className="section-eyebrow">FOLLOW-UP</p><h2>Outstanding requirements</h2></div><span>{outstandingRequirements.length}</span></div>
                {outstandingRequirements.length ? (
                  <ul className="reviewer-workbench-list">{outstandingRequirements.slice(0, 8).map((entry) => (
                    <li key={entry.id}>
                      <Link to={`/reviewer/box-office/${encodeURIComponent(entry.application.id)}`}><strong>{entry.application.id} · {entry.application.film.title}</strong></Link>
                      <span>{entry.label}</span>
                      {entry.note && <small>{entry.note}</small>}
                    </li>
                  ))}</ul>
                ) : <p className="reviewer-muted">No outstanding mandatory document or revenue-clarification requirements are recorded.</p>}
              </section>
              <section className="reviewer-workbench-panel">
                <div className="reviewer-section-heading"><div><p className="section-eyebrow">HISTORY</p><h2>Recently reviewed</h2></div></div>
                {recentlyReviewedApplications.length ? (
                  <ul className="reviewer-workbench-list">{recentlyReviewedApplications.map((item) => (
                    <li key={item.id}>
                      <Link to={`/reviewer/box-office/${encodeURIComponent(item.id)}`}><strong>{item.film.title} · {item.id}</strong></Link>
                      <span>{item.reviewOutcome?.decision?.replaceAll("_", " ") ?? item.status.replaceAll("_", " ")}</span>
                      <small>{date(item.reviewOutcome?.occurredAt ?? item.reviewDecisions?.at(-1)?.occurredAt)}</small>
                    </li>
                  ))}</ul>
                ) : <p className="reviewer-muted">No reviewer decisions have been recorded.</p>}
              </section>
              <section className="reviewer-workbench-panel">
                <div className="reviewer-section-heading"><div><p className="section-eyebrow">RECORDED EVENTS</p><h2>Notifications</h2></div></div>
                {reviewerNotifications.length ? (
                  <ul className="reviewer-workbench-list">{reviewerNotifications.map((event) => (
                    <li key={event.id}>
                      <Link to={`/reviewer/box-office/${encodeURIComponent(event.application.id)}`}><strong>{event.application.film.title} · {event.application.id}</strong></Link>
                      <span>{({
                        customer_underwriting_response_submitted: "Applicant clarification response received",
                        document_reference_submitted: "Document reference submitted",
                        release_date_change_requested: "Release-date change requested",
                      })[event.type]}</span>
                      <small>{date(event.occurredAt)}</small>
                    </li>
                  ))}</ul>
                ) : <p className="reviewer-muted">No applicant-response or evidence-reference events are recorded.</p>}
              </section>
            </div>
          </div>
        )}
        {!loading && !error && application && (
          <section className="portal-record-list">
            <Link className="text-link" to="/reviewer/box-office">← Back to reviewer queue</Link>
            <nav className="reviewer-detail-tabs" aria-label="Application review sections">
              {reviewTabs.map(([key, label]) => (
                <button
                  type="button"
                  key={key}
                  className={activeReviewSection === key ? "active" : ""}
                  aria-current={activeReviewSection === key ? "page" : undefined}
                  onClick={() => setActiveReviewSection(key)}
                >{label}</button>
              ))}
            </nav>
            {activeReviewSection === "submission" && <article className="portal-record-card">
              <div className="portal-record-top"><p className="section-eyebrow">APPLICATION STATUS</p><span className={`quote-status${application.status === "customer_response_received" ? " response-received" : ""}`}>{boxOfficeApplicationStatusLabel(application.status)}</span></div>
              <h2>{application.film.title}</h2>
              <dl className="portal-details">
                <div><dt>Applicant</dt><dd>{application.applicant.name} · {application.applicant.email} · {application.applicant.phone}</dd></div>
                <div><dt>Company / role</dt><dd>{application.applicant.company} · {application.applicant.role}</dd></div>
                <div><dt>Film</dt><dd>{application.film.type} · {application.film.genre} · {application.film.language} · {application.film.territory}</dd></div>
                <div><dt>Film production company</dt><dd>{application.film.productionCompany || "Not provided"}</dd></div>
                <div><dt>Production budget</dt><dd>{money(application.film.productionBudgetRupees, "INR")}</dd></div>
                <div><dt>Production and rights</dt><dd>{application.film.productionStatus} · {application.film.ownershipInterest}</dd></div>
                <div><dt>Financing</dt><dd>{application.film.financingSummary}</dd></div>
                <div><dt>Prior film history</dt><dd>{application.film.priorFilmHistory}</dd></div>
                <div><dt>Release</dt><dd>{application.release.theatricalDate} · {application.release.dateCertainty} · {application.release.distributor}</dd></div>
                <div><dt>Release evidence reference</dt><dd>{application.release.evidenceReference || "Not provided"}</dd></div>
                <div><dt>Release schedule</dt><dd>{application.release.schedule?.length ? application.release.schedule.map((item) => `${item.market}: ${item.date} (${item.format})`).join("; ") : "No additional schedule provided"}</dd></div>
                <div><dt>Collection history</dt><dd>{application.collectionHistory}</dd></div>
                <div><dt>Submitted</dt><dd>{date(application.createdAt)}</dd></div>
              </dl>
              {(application.customerResponses ?? []).length > 0 && (
                <section className="reviewer-customer-response">
                  <p className="section-eyebrow">CUSTOMER RESPONSE RECEIVED</p>
                  {application.customerResponses.map((customerResponse, index) => (
                    <article key={`${customerResponse.submittedAt}-${index}`}>
                      <p>{customerResponse.message}</p>
                      {customerResponse.evidenceReferences?.length > 0 && (
                        <p><strong>Evidence references:</strong> {customerResponse.evidenceReferences.join(", ")}</p>
                      )}
                      <time dateTime={customerResponse.submittedAt}>{date(customerResponse.submittedAt)}</time>
                    </article>
                  ))}
                </section>
              )}
            </article>}
            {activeReviewSection === "coverage" && <section className="reviewer-detail-grid">
              <article className="portal-record-card">
                <h2>Coverage & exposure</h2>
                <dl className="portal-details">
                  <div><dt>Product</dt><dd>CineShield Box Office · academic prototype</dd></div>
                  <div><dt>Territory</dt><dd>{application.film.territory || "Not provided"}</dd></div>
                  <div><dt>Production budget (declared)</dt><dd>{money(application.film.productionBudgetRupees, "INR")}</dd></div>
                  <div><dt>Production stage</dt><dd>{application.film.productionStatus || "Not provided"}</dd></div>
                  <div><dt>Release date</dt><dd>{application.release.theatricalDate} · {application.release.dateCertainty}</dd></div>
                  <div><dt>Distributor</dt><dd>{application.release.distributor || "Not provided"}</dd></div>
                  <div><dt>Release schedule</dt><dd>{application.release.schedule?.length ? application.release.schedule.map((item) => `${item.market}: ${item.date} (${item.format})`).join("; ") : "No additional schedule provided"}</dd></div>
                </dl>
                <p className="reviewer-methodology-note">The application contains no issued policy limit, approved terms, or coverage determination.</p>
              </article>
              <article className="portal-record-card">
                <h2>Declared rights and production context</h2>
                <p><strong>Ownership / control:</strong> {application.film.ownershipInterest || "Not provided"}</p>
                <p><strong>Financing:</strong> {application.film.financingSummary || "Not provided"}</p>
                <p><strong>Prior film history:</strong> {application.film.priorFilmHistory || "Not provided"}</p>
                <p><strong>Collection history:</strong> {application.collectionHistory || "Not provided"}</p>
              </article>
            </section>}
            {activeReviewSection === "risk" && <section className="reviewer-detail-grid risk-assessment-layout">
              <article className="portal-record-card risk-summary-card" aria-live="polite">
                <div className="risk-card-heading">
                  <div>
                    <p className="section-eyebrow">COMMERCIAL RISK</p>
                    <h2>Risk summary</h2>
                  </div>
                  {riskAnalysis && riskAssessed && riskAnalysis.riskCategory && (
                    <span className={`risk-category-badge risk-category-${riskAnalysis.riskCategory}`}>
                      {riskAnalysis.riskCategory} risk
                    </span>
                  )}
                </div>
                {riskAnalysisLoading && (
                  <p className="loading-message" role="status">Retrieving confirmed TMDB credits and assessing available history…</p>
                )}
                {riskAnalysisError && <p className="form-error" role="alert">{riskAnalysisError}</p>}
                {!riskAnalysisLoading && !riskAnalysisError && !riskAnalysis && (
                  savedRiskAssessment ? (
                    <p className="reviewer-muted" role="status">
                      The current risk assessment is not available yet. A saved assessment exists
                      {savedRiskAssessment.assessmentStatus === "ASSESSED" &&
                      Number.isFinite(savedRiskAssessment.riskScore) &&
                      savedRiskAssessment.riskCategory
                        ? ` (${savedRiskAssessment.riskCategory}, score ${savedRiskAssessment.riskScore}/100)`
                        : " but does not contain an assessed score"}.
                    </p>
                  ) : (
                    <p className="reviewer-muted" role="status">
                      Risk assessment not available yet. The initial assessment runs automatically;
                      confirm any relevant TMDB matches to include their history.
                    </p>
                  )
                )}
                {riskAnalysis && (
                  <>
                    {!riskAssessed && (
                      <p className="risk-assessment-status" role="status">
                        Insufficient Data — Risk Not Assessed
                      </p>
                    )}
                    <dl className="risk-results-summary">
                      <div className="risk-score-metric">
                        <dt>Risk score</dt>
                        <dd>{riskAssessed
                          ? <><strong>{riskAnalysis.riskScore}</strong><span>/100 · {riskAnalysis.riskCategory}</span></>
                          : <strong>Not available</strong>}</dd>
                      </div>
                      <div>
                        <dt>Evidence confidence</dt>
                        <dd>{riskAnalysis.dataQuality?.confidenceScore == null
                          ? "Not available"
                          : `${riskAnalysis.dataQuality.confidenceScore}% · ${riskAnalysis.dataQuality.confidenceLevel ?? "level unavailable"}`}</dd>
                      </div>
                      <div><dt>Historical movies</dt><dd>{historicalPerformanceSummary?.movieCount ?? "Not available"}</dd></div>
                      <div>
                        <dt>Financial coverage</dt>
                        <dd>{riskAnalysis.dataQuality?.financialCoveragePercent == null
                          ? "Not available"
                          : `${riskAnalysis.dataQuality.financialCoveragePercent}%`}</dd>
                      </div>
                      <div>
                        <dt>Financial data</dt>
                        <dd>
                          {riskAnalysis.dataQuality?.moviesWithUsableFinancialData ?? "Not available"} usable
                          <span>{riskAnalysis.dataQuality?.datasetMatchedMovieCount ?? "Not available"} dataset · {riskAnalysis.dataQuality?.tmdbOnlyFinancialMovieCount ?? "Not available"} TMDB-only</span>
                        </dd>
                      </div>
                      <div>
                        <dt>Financial conflicts</dt>
                        <dd>{riskAnalysis.dataQuality?.conflictingFinancialMovieCount ?? "Not available"} conflict
                          <span>{riskAnalysis.dataQuality?.missingFinancialMovieCount ?? "Not available"} missing · {riskAnalysis.dataQuality?.ambiguousFinancialMovieCount ?? "Not available"} ambiguous</span>
                        </dd>
                      </div>
                    </dl>
                    <p className="risk-summary-note">
                      Historical financial factor: {riskAnalysis.financialPerformance?.available
                        ? `${riskAnalysis.financialPerformance.score}/100 · ${riskAnalysis.financialPerformance.contributionToOverallRiskScore} score points`
                        : "unavailable"}.
                    </p>
                    <p className="risk-summary-note">
                      {riskAnalysis.dataQuality?.confidenceExplanation ?? "Confidence details are not available."}
                    </p>
                    <p className="risk-summary-note">Illustrative academic decision support only. No policy decision is made from this score.</p>
                  </>
                )}
              </article>
              <article className="portal-record-card risk-premium-card" aria-live="polite">
                <p className="section-eyebrow">ACADEMIC PRICING ILLUSTRATION</p>
                <h2>Risk-based premium calculation</h2>
                <p className="reviewer-methodology-note">
                  Academic illustration only—not actuarially validated or payable. The saved application budget and latest saved risk assessment are used; financial values are calculated on the server.
                </p>
                <p>Production budget in application: <strong>{premiumMoney(application.film.productionBudgetRupees)}</strong>. Approval accepts this saved budget; it cannot be changed through the calculation request.</p>
                {!savedRiskAssessment && !riskAnalysisLoading && (
                  <p className="reviewer-muted">Run and save a risk assessment first. A premium cannot be calculated without saved risk evidence.</p>
                )}
                {savedRiskAssessment?.assessmentStatus === "INSUFFICIENT_DATA" && (
                  <p className="form-error" role="status">
                    Premium unavailable: this application’s saved assessment has insufficient data. Add usable risk evidence and run a new assessment; no score or multiplier is inferred.
                  </p>
                )}
                {savedRiskAssessment && savedRiskAssessment.assessmentStatus !== "INSUFFICIENT_DATA" && !riskAssessed && (
                  <p className="form-error" role="status">The saved risk assessment is invalid or incomplete. Run a new assessment before calculating a premium.</p>
                )}
                {savedRiskAssessment?.assessmentStatus === "ASSESSED" && riskAssessed && (
                  <p className="risk-summary-note">
                    Saved risk: {savedRiskAssessment.riskCategory} · score {savedRiskAssessment.riskScore}/100 · assessed {date(savedRiskAssessment.assessmentTimestamp)}.
                  </p>
                )}
                {riskPremiumError && <p className="form-error" role="alert">{riskPremiumError}</p>}
                <button
                  className="outline-link"
                  type="button"
                  disabled={!riskAssessed || riskAnalysisLoading || riskPremiumLoading || saving}
                  onClick={calculateRiskPremium}
                >
                  {riskPremiumLoading ? "Calculating…" : "Calculate illustrative premium"}
                </button>
                {activeRiskPremiumCalculation?.status === "insufficient_data" && (
                  <p className="form-error" role="status">
                    {activeRiskPremiumCalculation.message ?? "Premium unavailable: a usable risk assessment is required."}
                  </p>
                )}
                {activeRiskPremiumCalculation?.status === "illustrative_only" &&
                  hasPremiumBreakdown(activeRiskPremiumCalculation) && (
                  <>
                    <dl className="risk-premium-breakdown">
                      <div><dt>Approved production budget</dt><dd>{premiumMoney(activeRiskPremiumCalculation.approvedProductionBudgetRupees, activeRiskPremiumCalculation.currency)}</dd></div>
                      <div><dt>Revenue threshold · 49%</dt><dd>{premiumMoney(activeRiskPremiumCalculation.revenueThresholdRupees, activeRiskPremiumCalculation.currency)}</dd></div>
                      <div><dt>Insured limit · 20%</dt><dd>{premiumMoney(activeRiskPremiumCalculation.insuredLimitRupees, activeRiskPremiumCalculation.currency)}</dd></div>
                      <div><dt>Base premium · {(activeRiskPremiumCalculation.basePremiumRate * 100).toFixed(2)}%</dt><dd>{premiumMoney(activeRiskPremiumCalculation.basePremiumRupees, activeRiskPremiumCalculation.currency)}</dd></div>
                      <div><dt>Risk loading · {(activeRiskPremiumCalculation.riskLoadingRate * 100).toFixed(2)}%</dt><dd>{premiumMoney(activeRiskPremiumCalculation.riskLoadingPremiumRupees, activeRiskPremiumCalculation.currency)}</dd></div>
                      <div><dt>Total premium</dt><dd>{premiumMoney(activeRiskPremiumCalculation.totalPremiumRupees, activeRiskPremiumCalculation.currency)}</dd></div>
                      <div><dt>Saved risk score and category</dt><dd>{activeRiskPremiumCalculation.riskAssessment.riskScore}/100 · {activeRiskPremiumCalculation.riskAssessment.riskCategory}</dd></div>
                      <div><dt>Calculated at</dt><dd>{date(activeRiskPremiumCalculation.calculatedAt)}</dd></div>
                    </dl>
                    <p className="risk-summary-note">
                      {activeRiskPremiumCalculation.calculationBreakdown.formula}: base premium plus risk-loading premium. {activeRiskPremiumCalculation.calculationBreakdown.rounding}
                    </p>
                    <p className="risk-summary-note">Saved risk assessment: {activeRiskPremiumCalculation.riskAssessment.riskCategory} ({activeRiskPremiumCalculation.riskAssessment.riskScore}/100), assessed {date(activeRiskPremiumCalculation.riskAssessment.assessmentTimestamp)}. Reviewer {activeRiskPremiumCalculation.reviewerId}; calculation configuration {activeRiskPremiumCalculation.configurationVersion}.</p>
                    <ul className="detail-bullets">
                      {(Array.isArray(activeRiskPremiumCalculation.assumptions)
                        ? activeRiskPremiumCalculation.assumptions
                        : []).map((assumption) => <li key={assumption}>{assumption}</li>)}
                    </ul>
                    <p className="portal-prototype-notice">This saved calculation is illustrative only and is not actuarially validated. Approval records these values in an active prototype policy workflow; it does not create real-world insurance coverage.</p>
                  </>
                )}
                {(application.riskBasedPremiumCalculations ?? []).some(hasPremiumBreakdown) && (
                  <details>
                    <summary>Saved premium calculation history ({application.riskBasedPremiumCalculations.length})</summary>
                    <ul className="detail-bullets">
                      {application.riskBasedPremiumCalculations.filter(hasPremiumBreakdown).map((calculation) => (
                        <li key={calculation.id}>
                          <strong>{premiumMoney(calculation.totalPremiumRupees, calculation.currency)} illustrative total premium</strong>
                          <br />Budget {premiumMoney(calculation.approvedProductionBudgetRupees, calculation.currency)} · threshold {premiumMoney(calculation.revenueThresholdRupees, calculation.currency)} · limit {premiumMoney(calculation.insuredLimitRupees, calculation.currency)}
                          <br />Base {premiumMoney(calculation.basePremiumRupees, calculation.currency)} at {(calculation.basePremiumRate * 100).toFixed(2)}% · risk loading {premiumMoney(calculation.riskLoadingPremiumRupees, calculation.currency)} at {(calculation.riskLoadingRate * 100).toFixed(2)}%
                          <br />Saved risk: {calculation.riskAssessment.riskCategory} ({calculation.riskAssessment.riskScore}/100) · assessed {date(calculation.riskAssessment.assessmentTimestamp)}
                          <br />Calculated {date(calculation.calculatedAt)} · reviewer {calculation.reviewerId} · configuration {calculation.configurationVersion}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </article>
              {riskAnalysis && riskConclusion && (
                <article className="portal-record-card risk-conclusion-card" aria-live="polite">
                  <h2>Risk Conclusion &amp; Reviewer Guidance</h2>
                  <p>{riskConclusion.conclusion}</p>
                  <h3>Reviewer actions</h3>
                  <ul className="risk-conclusion-actions">
                    {riskConclusion.reviewerActions.map((action) => (
                      <li key={action}>{action}</li>
                    ))}
                  </ul>
                  <p className="risk-summary-note">
                    This indicative assessment does not approve, decline, or determine a premium for the application.
                  </p>
                </article>
              )}
              <article className="portal-record-card risk-flags-card">
                <h2>Application-specific review flags</h2>
                {(application.reviewFlags ?? []).length ? (
                  <ul className="risk-flag-list">{application.reviewFlags.map((flag) => (
                    <li className="risk-flag-row" key={flag.code}><strong>{flag.code.replaceAll("_", " ")}</strong><span>{flag.details}</span></li>
                  ))}</ul>
                ) : <p className="reviewer-muted">No saved review flags are recorded for this application.</p>}
                {(application.releaseConflicts ?? []).length > 0 && (
                  <>
                    <h3>Recorded release conflicts</h3>
                    <ul className="risk-flag-list">{application.releaseConflicts.map((conflict, index) => <li className="risk-flag-row" key={`${conflict.date}-${index}`}><strong>Release conflict</strong><span>{conflict.date} · {conflict.territory}</span></li>)}</ul>
                  </>
                )}
              </article>
              {riskAnalysis && <article className="portal-record-card risk-history-card">
                <h2>Historical performance summary</h2>
                <p>Released TMDB films below are historical evidence only. The saved application is the insured film and is excluded. TMDB financial figures are unverified and do not establish box-office gross, producer net, or eligible insured revenue.</p>
                <p><strong>Director experience:</strong> {riskAnalysis.directorExperienceStatus}.
                  {riskAnalysis.directorExperienceStatus === "DEBUT"
                    ? " No prior released feature-film history was reviewer-confirmed; debut status does not add risk."
                    : riskAnalysis.directorExperienceStatus === "UNKNOWN"
                      ? " Experience remains unconfirmed; verify prior released feature-film history."
                      : " Prior released feature-film history was identified; only usable, source-consistent financial evidence contributes to the score."}
                </p>
                <div className="risk-signal-grid">
                  <section className="risk-signal-panel">
                    <h3>Stronger signals</h3>
                    <p>{historicalPerformanceSummary.strongPerformances.length
                      ? historicalPerformanceSummary.strongPerformances.map(({ label, score }) => `${label} · ${score}/100 risk`).join("; ")
                      : "None established from available data."}</p>
                  </section>
                  <section className="risk-signal-panel">
                    <h3>Weaker signals</h3>
                    <p>{historicalPerformanceSummary.weakPerformances.length
                      ? historicalPerformanceSummary.weakPerformances.map(({ label, score }) => `${label} · ${score}/100 risk`).join("; ")
                      : "None established from available data."}</p>
                  </section>
                </div>
                <ul className="risk-factor-grid">
                      {[
                        ["Director", "directorHistory"],
                        ["Producers", "producerHistory"],
                        ["Cast", "castHistory"],
                        ["Comparable movies", "comparableFilmPerformance"],
                        ["Production company", "productionCompanyHistory"],
                      ].map(([label, key]) => {
                        const factor = riskAnalysis.factorBreakdown.find((item) => item.key === key);
                        return (
                          <li className="risk-factor-card" key={key}>
                            <strong>{label}</strong>
                            <span>{factor?.available
                              ? `${factor.financialFilmCount} unique financial movie(s); ${factor.score}/100 risk · ${factor.contributionToOverallRiskScore} score points contributed.`
                              : "No usable financial performance history; the factor is unavailable and reduces confidence."}</span>
                          </li>
                        );
                      })}
                </ul>

                {riskAnalysis.datasetFinancialAnalysis && (
                  <section className="risk-dataset-analysis">
                    <h3>Supplemental dataset financial analysis</h3>
                    <p>
                      Retrieved {riskAnalysis.datasetFinancialAnalysis.historicalMoviesRetrieved} historical movie(s);
                      matched dataset records for {riskAnalysis.datasetFinancialAnalysis.historicalMoviesEnriched}.
                      {" "}{riskAnalysis.datasetFinancialAnalysis.moviesWithUnavailableFinancialData} have no usable
                      financial values; {riskAnalysis.datasetFinancialAnalysis.moviesWithConflictingFinancialData}
                      {" "}have conflicting figures; {riskAnalysis.datasetFinancialAnalysis.ambiguousFinancialMovieCount}
                      {" "}have multiple source records.
                    </p>
                    <p>{riskAnalysis.datasetFinancialAnalysis.explanation}</p>
                    {riskAnalysis.datasetFinancialAnalysis.performanceComparisons.length > 0 && (
                      <details>
                        <summary>
                          {riskAnalysis.datasetFinancialAnalysis.scoredComparisonCount} of
                          {" "}{riskAnalysis.datasetFinancialAnalysis.datasetPerformanceComparisonCount} source-matched
                          INR comparison(s) used in scored factor(s)
                        </summary>
                        <ul className="reviewer-workbench-list">
                          {riskAnalysis.datasetFinancialAnalysis.performanceComparisons.map((comparison, index) => (
                            <li key={`${comparison.movieId}-${comparison.sourceId}-${comparison.rowNumber}-${comparison.metric}-${index}`}>
                              <strong>{comparison.title} · {comparison.releaseYear} · {comparison.metric}</strong>
                              <span>
                                {comparison.grossToBudgetRatio.toLocaleString("en-US", { maximumFractionDigits: 2 })}× ·
                                {" "}gross {formatINR(Math.round(comparison.grossINR))} / budget {formatINR(Math.round(comparison.budgetINR))} ·
                                {" "}{comparison.source} · {comparison.currencyStatus} · {comparison.verificationStatus} ·
                                {" "}{comparison.usedInRiskScore
                                  ? `used in ${comparison.factorKeys.join(", ")} · ${comparison.riskScore}/100 risk`
                                  : "not used in score"}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </section>
                )}

                <h3>Previous Movies Performance</h3>
                <p className="risk-history-note">
                  Historical financial data availability varies by movie. Missing values are excluded from calculations and are not treated as zero. Source verification and risk-score contribution are reported separately. Where metric-level scoring attribution is unavailable, no contribution is inferred.
                </p>
                <p className="risk-history-caption">
                  Financial values retain their source, metric, native unit, and verification status. Dataset INR values use an unverified project assumption when the source currency is undocumented. TMDB revenue is not automatically treated as box-office gross or eligible insured revenue.
                </p>
                {previousMoviePerformance.length ? (
                  <div
                    className="risk-history-table-scroll"
                    role="region"
                    aria-label="Previous movies performance table"
                    tabIndex={0}
                  >
                    <table className="risk-history-table">
                      <caption>Historical performance evidence, one row per movie</caption>
                      <thead>
                        <tr>
                          <th scope="col">Movie title</th>
                          <th scope="col">Release year</th>
                          <th scope="col">Related person and role</th>
                          <th scope="col">Production budget</th>
                          <th scope="col">India gross / box-office collection</th>
                          <th scope="col">Worldwide gross</th>
                          <th scope="col">Financial data status</th>
                          <th scope="col">Risk score use</th>
                          <th scope="col">Source / data quality</th>
                        </tr>
                      </thead>
                      <tbody>
                        {previousMoviePerformance.map((movie) => {
                          const financialDisplay = getHistoricalMovieFinancialDisplay(movie);
                          const comparisons = historicalComparisonsByMovie.get(movie.id) ?? [];
                          const grossKind = (candidate) => {
                            const metric = String(candidate.metric ?? "").toLowerCase();
                            if (metric.includes("india")) return "india";
                            if (metric.includes("worldwide")) return "worldwide";
                            return null;
                          };
                          const boxOfficeCandidates = financialDisplay.boxOfficeCollections;
                          const indiaGrossCandidates = boxOfficeCandidates.filter(
                            (candidate) => grossKind(candidate) === "india",
                          );
                          const worldwideGrossCandidates = boxOfficeCandidates.filter(
                            (candidate) => grossKind(candidate) === "worldwide",
                          );
                          const tmdbGross = financialDisplay.tmdbGross;
                          if (tmdbGross && grossKind(tmdbGross) === "india") {
                            indiaGrossCandidates.push(tmdbGross);
                          }
                          if (tmdbGross && grossKind(tmdbGross) === "worldwide") {
                            worldwideGrossCandidates.push(tmdbGross);
                          }
                          const budgetCandidates = [
                            ...(financialDisplay.budget ? [financialDisplay.budget] : []),
                            ...financialDisplay.datasetBudgetCandidates,
                          ];
                          const allFinancialCandidates = [
                            ...budgetCandidates,
                            ...boxOfficeCandidates,
                            ...(financialDisplay.revenue ? [financialDisplay.revenue] : []),
                            ...(financialDisplay.tmdbGross ? [financialDisplay.tmdbGross] : []),
                          ];
                          const renderFinancialCandidates = (
                            candidates,
                            metricType,
                            metricLabel,
                          ) => {
                            const metricStatus = getHistoricalMetricStatus(candidates);
                            if (!candidates.length) {
                              return (
                                <div className="risk-history-metric-state">
                                  <span className="risk-data-status risk-data-missing">{metricStatus}</span>
                                  <span>Not available</span>
                                  <span>{getHistoricalMetricScoringStatus(null, metricType, comparisons)}</span>
                                </div>
                              );
                            }
                            return (
                              <div className="risk-history-values">
                                <span className={`risk-data-status risk-data-${metricStatus.toLowerCase().replaceAll(" ", "-")}`}>
                                  {metricStatus}
                                </span>
                                {candidates.map((candidate, index) => (
                                  <span
                                    className="risk-history-value"
                                    key={`${candidate.sourceId || candidate.source || "source"}-${candidate.rowNumber ?? index}-${candidate.metric || "metric"}`}
                                  >
                                    <strong>
                                      {Number.isFinite(candidate.value) && candidate.value >= 0
                                        ? `${candidate.currency ? `${candidate.currency} ` : ""}${formatReportedAmount(candidate.value)}${candidate.unit ? ` ${candidate.unit}` : ""}`
                                        : "Not available"}
                                    </strong>
                                    <small>
                                      {candidate.source || "Source unavailable"} · {candidate.metric || metricLabel}
                                      {" · "}{getHistoricalCurrencyDescription(candidate)}
                                      {candidate.verificationStatus === "verified"
                                        ? " · Verified"
                                        : candidate.verificationStatus === "rejected"
                                          ? " · Rejected"
                                          : " · Unverified"}
                                    </small>
                                    <small>
                                      Data: {metricStatus} · Scoring: {getHistoricalMetricScoringStatus(
                                        candidate,
                                        metricType,
                                        comparisons,
                                      )}
                                    </small>
                                    <small>
                                      {metricStatus === "Conflict"
                                        ? "Source conflict retained; conflicting values are not combined."
                                        : Number.isFinite(candidate.normalizedINR)
                                          ? `Normalization: ${formatINR(Math.round(candidate.normalizedINR))}; normalization does not verify the source value.`
                                          : `Normalization unavailable: ${candidate.currencyStatus || "no normalized value"}.`}
                                    </small>
                                  </span>
                                ))}
                              </div>
                            );
                          };
                          const metricStatuses = [
                            ["Production budget", budgetCandidates, "budget"],
                            ["India gross", indiaGrossCandidates, "indiaGross"],
                            ["Worldwide gross", worldwideGrossCandidates, "worldwideGross"],
                          ];
                          const getMetricAttribution = (candidates, metricType) => {
                            if (!candidates.length) {
                              return getHistoricalMetricScoringStatus(null, metricType, comparisons);
                            }
                            const statuses = candidates.map((candidate) =>
                              getHistoricalMetricScoringStatus(candidate, metricType, comparisons),
                            );
                            if (statuses.includes("Used in risk score")) return "Used in risk score";
                            if (statuses.every((status) => status === "Not used in risk score")) {
                              return "Not used in risk score";
                            }
                            return "Attribution unavailable";
                          };
                          return (
                            <tr key={movie.id}>
                              <th scope="row">{movie.title || "Title unavailable"}</th>
                              <td>{movie.releaseYear || "Not available"}</td>
                              <td>{movie.evidenceContexts.length ? movie.evidenceContexts.join(" · ") : "Not available"}</td>
                              <td>{renderFinancialCandidates(budgetCandidates, "budget", "Production budget")}</td>
                              <td>{renderFinancialCandidates(indiaGrossCandidates, "indiaGross", "India gross")}</td>
                              <td>{renderFinancialCandidates(worldwideGrossCandidates, "worldwideGross", "Worldwide gross")}</td>
                              <td>
                                <div className="risk-history-status-list">
                                  {metricStatuses.map(([label, candidates, metricType]) => (
                                    <span key={metricType}>
                                      <strong>{label}:</strong>{" "}
                                      {getHistoricalMetricStatus(candidates)}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td>
                                <div className="risk-history-status-list">
                                  {metricStatuses.map(([label, candidates, metricType]) => (
                                    <span key={metricType}>
                                      <strong>{label}:</strong>{" "}
                                      {getMetricAttribution(candidates, metricType)}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td>
                                <details className="risk-history-source">
                                  <summary>Details</summary>
                                  <p>TMDB revenue is provider-reported and unverified; its financial currency and revenue type are unspecified unless an explicit gross metric is configured. It is not automatically treated as box-office gross, producer net, or eligible insured revenue.</p>
                                  {financialDisplay.budgetFallbackStatus === "multiple_candidates" && (
                                    <p>TMDB did not report a usable budget. Multiple dataset records match; values are kept separate for reviewer comparison and no value is selected.</p>
                                  )}
                                  {allFinancialCandidates.map((candidate, index) => (
                                    (() => {
                                      const kind = grossKind(candidate);
                                      const candidateMetricType =
                                        String(candidate.metric ?? "").toLowerCase().includes("budget")
                                          ? "budget"
                                          : kind === "india"
                                            ? "indiaGross"
                                            : kind === "worldwide"
                                              ? "worldwideGross"
                                              : null;
                                      return (
                                        <p key={`${candidate.sourceId || candidate.source || "source"}-${candidate.rowNumber ?? index}-${candidate.metric || "metric"}`}>
                                          <strong>{candidate.metric || "Financial figure"}</strong>
                                          {" · "}{Number.isFinite(candidate.value)
                                            ? `${formatReportedAmount(candidate.value)}${candidate.unit ? ` ${candidate.unit}` : ""} · `
                                            : ""}
                                          {candidate.source || "Source unavailable"}
                                          {candidate.sourceFile ? ` · ${candidate.sourceFile}` : ""}
                                          {candidate.rowNumber ? ` · row ${candidate.rowNumber}` : ""}
                                          {` · ${getHistoricalCurrencyDescription(candidate)}`}
                                          {candidate.verificationStatus === "verified"
                                            ? " · Verified"
                                            : candidate.verificationStatus === "rejected"
                                              ? " · Rejected"
                                              : " · Unverified"}
                                          {Number.isFinite(candidate.normalizedINR)
                                            ? ` · normalized ${formatINR(Math.round(candidate.normalizedINR))}`
                                            : ` · excluded from INR calculation: ${candidate.currencyStatus || "not normalized"}`}
                                          {candidate.conversionSource ? ` · ${candidate.conversionSource}` : ""}
                                          {` · Scoring: ${candidateMetricType
                                            ? getHistoricalMetricScoringStatus(candidate, candidateMetricType, comparisons)
                                            : "Attribution unavailable"}`}
                                          {!candidateMetricType && candidate.sourceId === "tmdb" && financialDisplay.tmdbGross === null
                                            ? " · Excluded from gross comparisons: revenue type unspecified"
                                            : ""}
                                        </p>
                                      );
                                    })()
                                  ))}
                                  {financialDisplay.sourceAvailability.map((source) => (
                                    <p key={source.sourceId}>
                                      {source.name}: {source.status === "available"
                                        ? `${source.recordCount} records loaded`
                                        : source.message || "Unavailable"}
                                    </p>
                                  ))}
                                  {financialDisplay.warnings.map((warning, index) => (
                                    <p key={`${warning}-${index}`}>{warning}</p>
                                  ))}
                                  {comparisons.length > 0 && (
                                    <p>
                                      Comparison status: {comparisons.map((comparison) =>
                                        `${comparison.metric} · ${comparison.source} · ${comparison.verificationStatus} · ${comparison.usedInRiskScore === true
                                          ? `used in ${comparison.factorKeys.join(", ")} factor(s)`
                                          : comparison.usedInRiskScore === false
                                            ? "not used in score"
                                            : "attribution unavailable"}`,
                                      ).join("; ")}
                                    </p>
                                  )}
                                  <p>Supplemental gross-to-budget comparisons pair figures only from the same dataset record and matching native unit. They remain unverified; dataset INR normalization follows the project assumption when source currency is undocumented.</p>
                                </details>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="reviewer-muted">No released historical movies with valid release dates were returned from the selected TMDB records.</p>
                )}

                    <details className="risk-analysis-details">
                      <summary>Detailed analysis, completeness, and reviewer inputs</summary>
                      <h3>Application data completeness</h3>
                      <p>{riskAnalysis.applicationCompleteness.presentCount} of {riskAnalysis.applicationCompleteness.totalCount} tracked application fields are present.</p>
                      <ul className="reviewer-workbench-list">{riskAnalysis.applicationCompleteness.fields.map((field) => (
                        <li key={field.key}><strong>{field.present ? "Present" : "Missing"} · {field.label}</strong></li>
                      ))}</ul>
                      {riskAnalysis.applicationCompleteness.missingInformation.length > 0 && (
                        <>
                          <h4>Application information needed</h4>
                          <ul className="detail-bullets">{riskAnalysis.applicationCompleteness.missingInformation.map((item) => <li key={item}>{item}</li>)}</ul>
                        </>
                      )}
                      <h3>Saved-application financial assessment</h3>
                      <p>Status: {riskAnalysis.financialAssessment.status}. This uses the saved application budget and only accepted, verified eligible revenue backed by saved evidence references.</p>
                      <p>Saved production budget: {riskAnalysis.financialAssessment.productionBudget.amount === null ? "Missing" : formatINR(riskAnalysis.financialAssessment.productionBudget.amount)} · {riskAnalysis.financialAssessment.productionBudget.sourceStatus.replaceAll("_", " ")}.</p>
                      <p>Accepted, verified revenue evidence: {riskAnalysis.financialAssessment.revenueEvidenceReferences.length ? riskAnalysis.financialAssessment.revenueEvidenceReferences.join(", ") : "None available"}.</p>
                      <h4>Saved revenue rights and evidence references</h4>
                      {riskAnalysis.insuredFilm.revenueRights.length ? (
                        <ul className="reviewer-workbench-list">{riskAnalysis.insuredFilm.revenueRights.map((stream, index) => (
                          <li key={`${stream.category}-${stream.evidenceReference}-${index}`}>
                            <strong>{stream.category.replaceAll("_", " ")} · {stream.classification} · {stream.currency}</strong>
                            <span>Declared producer net: {money(stream.declaredNetProducerRevenue, stream.currency)} · acceptance: {stream.acceptanceStatus} · verification: {stream.verificationStatus} · evidence: {stream.evidenceReference || "not provided"}</span>
                          </li>
                        ))}</ul>
                      ) : <p className="reviewer-muted">No revenue rights or receipts were saved on this application.</p>}
                      {riskAnalysis.financialAssessment.status === "analyzed" ? (
                        <>
                          <p>Eligible revenue: {formatINR(riskAnalysis.financialAssessment.metrics.eligibleRevenue.value)} · revenue-to-budget ratio: {riskAnalysis.financialAssessment.metrics.revenueToBudgetRatio.value}.</p>
                          <p>{riskAnalysis.financialAssessment.disclaimer}</p>
                        </>
                      ) : (
                        <ul className="detail-bullets">{riskAnalysis.financialAssessment.reasons.map((item) => <li key={item}>{item}</li>)}</ul>
                      )}
                      <h3>Illustrative factor breakdown</h3>
                      <p>Available historical factors use source-consistent INR gross-to-budget ratios; missing factors are omitted and remaining factor weights are normalized. The INR currency assumption and all financial figures remain unverified.</p>
                      <ul className="reviewer-workbench-list">{riskAnalysis.factorBreakdown.map((factor) => (
                        <li key={factor.key}>
                          <strong>{factor.label}: {factor.available ? `${factor.score}/100 risk · ${factor.effectiveWeightPercent}% effective weight · ${factor.contributionToOverallRiskScore} score points` : "unavailable · excluded from score"}</strong>
                          <span>{factor.explanation}</span>
                        </li>
                      ))}</ul>
                      <h3>Comparable film selection</h3>
                      <p>{riskAnalysis.comparableFilmReview.includedFilmCount} of {riskAnalysis.comparableFilmReview.confirmedFilmCount} selected comparables matched the application language and genre.</p>
                      {riskAnalysis.comparableFilmReview.excludedFilms.length > 0 && (
                        <ul className="detail-bullets">{riskAnalysis.comparableFilmReview.excludedFilms.map((film, index) => (
                          <li key={`${film.title}-${index}`}>{film.title}: {film.reason}</li>
                        ))}</ul>
                      )}
                      <h3>Data completeness and confidence</h3>
                      <p>Available factor weight: {riskAnalysis.dataQuality?.dataCompletenessPercent ?? "Not available"}% · confidence: {riskAnalysis.dataQuality?.confidenceScore ?? "Not available"}% ({riskAnalysis.dataQuality?.confidenceLevel ?? "level unavailable"}) · source quality: {riskAnalysis.dataQuality?.source ?? "Not available"}</p>
                      {riskAnalysis.missingInformation.length > 0 && (
                        <>
                          <h4>Manual review required</h4>
                          <ul className="detail-bullets">{riskAnalysis.missingInformation.map((item) => <li key={item}>{item}</li>)}</ul>
                        </>
                      )}
                      <p><strong>Insured application:</strong> {riskAnalysis.insuredFilm.title} · proposed release {riskAnalysis.insuredFilm.releaseDate} · production company {riskAnalysis.insuredFilm.productionCompany || "not provided"}. This application record—not a TMDB movie—is the insured film.</p>
                      <p className="reviewer-methodology-note">{riskAnalysis.disclaimer}</p>
                      <p><strong>Reviewer decision:</strong> This score does not approve or reject the application. Final judgment remains with the authorized reviewer/underwriter.</p>
                    </details>
              </article>}
              <article className="portal-record-card risk-tmdb-inputs">
                <h2>TMDB commercial-risk inputs</h2>
                <p>Saved application names are searched automatically. Confirm each ambiguous TMDB match before it is included. TMDB is metadata, not a financial evidence verifier.</p>
                <div className="reviewer-action-row risk-assessment-actions">
                  <button
                    className="outline-link risk-primary-action"
                    type="button"
                    disabled={riskAnalysisLoading || saving}
                    onClick={runRiskAnalysis}
                  >
                    {riskAnalysisLoading ? "Running assessment…" : riskAnalysis ? "Run assessment again" : "Run commercial risk assessment"}
                  </button>
                </div>
                {personTargets.length ? personTargets.map((target) => {
                  const search = tmdbSearches[target.key];
                  const confirmed = confirmedPeople[target.key];
                  return (
                    <section className={`review-document-row risk-match-card${confirmed ? " is-confirmed" : ""}`} key={target.key}>
                      <strong><span>{target.role.replaceAll("_", " ")}</span><span>Applicant supplied: {target.name}</span></strong>
                      {target.role === "director" && (
                        <label>
                          Director experience (reviewer confirmation)
                          <select
                            value={directorExperienceStatus}
                            onChange={(event) => setDirectorExperienceStatus(event.target.value)}
                          >
                            <option value="UNKNOWN">Unknown / not confirmed</option>
                            <option value="DEBUT">Debut — no prior released feature films</option>
                            <option value="EXPERIENCED">Experienced — prior released feature films</option>
                          </select>
                          <span className="field-help">Debut status is not a negative score. Confirm the history before selecting a status; a status that conflicts with returned TMDB credits is reported as unknown.</span>
                        </label>
                      )}
                      {confirmed ? (
                        <p role="status">Reviewer-confirmed TMDB match: {confirmed.name} (ID {confirmed.tmdbPersonId})
                          <button className="outline-link" type="button" onClick={() => setConfirmedPeople((current) => {
                            const next = { ...current };
                            delete next[target.key];
                            return next;
                          })}>Remove match</button>
                        </p>
                      ) : (
                        <button className="outline-link" type="button" disabled={search?.loading} onClick={() => searchTmdbPerson(target)}>
                          {search?.loading ? "Searching TMDB…" : "Search TMDB person"}
                        </button>
                      )}
                      {search?.error && <p className="form-error" role="alert">{search.error}</p>}
                      {search?.results?.length > 0 && (
                        <>
                          {search.results.length > 1 && (
                            <p className="reviewer-muted">TMDB returned multiple possible identities. Treat these as ambiguous until the reviewer confirms the correct person; unselected candidates are excluded.</p>
                          )}
                          <ul className="reviewer-workbench-list risk-match-results">{search.results.map((person) => (
                          <li key={person.id}>
                            <strong>{person.name} · {person.knownForDepartment || "Department unavailable"}</strong>
                            <span>{person.knownFor.map(({ title }) => title).filter(Boolean).join(", ") || "No known-for titles returned"}</span>
                            <button className="outline-link" type="button" onClick={() => setConfirmedPeople((current) => ({
                              ...current,
                              [target.key]: {
                                role: target.role,
                                name: target.name,
                                tmdbPersonId: person.id,
                              },
                            }))}>Confirm this person match</button>
                          </li>
                          ))}</ul>
                        </>
                      )}
                      {search && !search.loading && !search.error && search.results.length === 0 && (
                        <p className="reviewer-muted">TMDB returned no person matches.</p>
                      )}
                    </section>
                  );
                }) : <p className="reviewer-muted">No director, producer, or cast names were provided in this application.</p>}

                <h3>Film production company</h3>
                {application.film.productionCompany ? (
                  <section className={`review-document-row risk-match-card${confirmedProductionCompany ? " is-confirmed" : ""}`}>
                    <strong><span>Film production company</span><span>Applicant supplied: {application.film.productionCompany}</span></strong>
                    {confirmedProductionCompany ? (
                      <p role="status">Reviewer-confirmed TMDB company: {confirmedProductionCompany.name} (ID {confirmedProductionCompany.tmdbCompanyId})
                        <button className="outline-link" type="button" onClick={() => setConfirmedProductionCompany(null)}>Remove match</button>
                      </p>
                    ) : (
                      <p>Search results are pre-populated; confirm the correct company to retrieve its released film history.</p>
                    )}
                    {tmdbSearches.productionCompany?.loading && <p role="status">Searching TMDB companies…</p>}
                    {tmdbSearches.productionCompany?.error && <p className="form-error" role="alert">{tmdbSearches.productionCompany.error}</p>}
                    {tmdbSearches.productionCompany?.results?.length > 0 && !confirmedProductionCompany && (
                      <ul className="reviewer-workbench-list risk-match-results">{tmdbSearches.productionCompany.results.map((company) => (
                        <li key={company.id}>
                          <strong>{company.name} · {company.originCountry || "Country unavailable"}</strong>
                          <button className="outline-link" type="button" onClick={() => setConfirmedProductionCompany({
                            name: application.film.productionCompany,
                            tmdbCompanyId: company.id,
                          })}>Confirm this company match</button>
                        </li>
                      ))}</ul>
                    )}
                    {tmdbSearches.productionCompany && !tmdbSearches.productionCompany.loading &&
                      !tmdbSearches.productionCompany.error &&
                      tmdbSearches.productionCompany.results.length === 0 && (
                        <p className="reviewer-muted">TMDB returned no company matches; company history is unavailable.</p>
                      )}
                  </section>
                ) : <p className="reviewer-muted">No film production company was saved on this application. Applicant company details are not substituted.</p>}

                <h3>Reviewer-confirmed comparable films</h3>
                <section className="review-document-row risk-match-card risk-comparable-search">
                  <label>Search a film to consider as a comparable
                    <input value={comparableSearchQuery} maxLength="120" onChange={(event) => setComparableSearchQuery(event.target.value)} />
                  </label>
                  <button className="outline-link" type="button" disabled={!comparableSearchQuery.trim() || tmdbSearches.comparables?.loading || confirmedComparableFilms.length >= 5} onClick={() => searchTmdbMovies("comparables", comparableSearchQuery)}>
                    {tmdbSearches.comparables?.loading ? "Searching TMDB…" : "Search comparable films"}
                  </button>
                  {tmdbSearches.comparables?.error && <p className="form-error" role="alert">{tmdbSearches.comparables.error}</p>}
                  {tmdbSearches.comparables?.results?.length > 0 && (
                    <ul className="reviewer-workbench-list risk-match-results">{tmdbSearches.comparables.results.map((movie) => (
                      <li key={movie.id}>
                        <strong>{movie.title} ({movie.releaseDate || "date unavailable"})</strong>
                        <span>{movie.language || "Language unavailable"} · {movie.overview || "No overview returned"}</span>
                        <button className="outline-link" type="button" disabled={confirmedComparableFilms.some(({ id }) => id === movie.id) || confirmedComparableFilms.length >= 5} onClick={() => confirmComparableFilm(movie)}>Confirm as comparable</button>
                      </li>
                    ))}</ul>
                  )}
                </section>
                {confirmedComparableFilms.map((movie) => (
                  <div className="review-document-row risk-match-card" key={movie.id}>
                    <strong>Confirmed comparable: {movie.title} · {movie.releaseDate || "Release date unavailable"}</strong>
                    <p>TMDB budget: {movie.budget === null ? "Not reported" : `${movie.budget.toLocaleString("en-IN")} (currency unspecified)`}; revenue: {movie.revenue === null ? "Not reported" : `${movie.revenue.toLocaleString("en-IN")} (currency unspecified)`}.</p>
                    <button className="outline-link" type="button" onClick={() => setConfirmedComparableFilms((current) => current.filter(({ id }) => id !== movie.id))}>Remove comparable</button>
                  </div>
                ))}

              </article>
            </section>}
            {activeReviewSection === "revenue" && <article className="portal-record-card">
              <h2>Revenue and evidence references</h2>
              <label>Reviewer rationale for revenue/evidence actions (required)
                <textarea minLength="5" maxLength="1000" value={reason} onChange={(event) => setReason(event.target.value)} />
              </label>
              {application.revenueStreams.map((stream) => (
                <div className="review-document-row" key={stream.id}>
                  <div>
                    <strong>{stream.category.replaceAll("_", " ")} · {stream.currency} · {stream.territory}</strong>
                    <p>Agreement: {stream.agreementReference} · evidence reference: {stream.evidenceReference || "Not provided"}</p>
                    <p>Gross: {money(stream.grossAmount, stream.currency)} · producer share: {money(stream.producerShareAmount, stream.currency)} · deductions: {money(stream.deductionsAmount, stream.currency)}</p>
                    <p>Declared net: {money(stream.declaredNetProducerRevenue, stream.currency)} · reviewer accepted: {money(stream.reviewerAcceptedNetRevenueRupees, stream.currency)} · verified: {money(stream.verifiedNetProducerRevenueRupees, stream.currency)}</p>
                    <p>Status: {stream.acceptanceStatus.replaceAll("_", " ")} / {stream.verificationStatus.replaceAll("_", " ")}</p>
                    {(stream.reviewHistory ?? []).map((item, index) => <p key={`${item.occurredAt}-${index}`}>{item.decision.replaceAll("_", " ")} · {item.reason} · {date(item.occurredAt)}</p>)}
                    <label>Accepted net (maximum declared amount)
                      <input type="number" min="0" max={stream.declaredNetProducerRevenue} step="1" value={acceptedAmounts[stream.id] ?? stream.declaredNetProducerRevenue} onChange={(event) => setAcceptedAmounts((current) => ({ ...current, [stream.id]: event.target.value }))} />
                    </label>
                    <div className="reviewer-action-row">
                      <button className="outline-link" type="button" disabled={saving} onClick={() => recordRevenueDecision(stream, "accepted")}>Accept declared revenue</button>
                      <button className="outline-link" type="button" disabled={saving} onClick={() => recordRevenueDecision(stream, "verified")}>Mark revenue verified</button>
                      <button className="outline-link" type="button" disabled={saving} onClick={() => recordRevenueDecision(stream, "needs_clarification")}>Needs clarification</button>
                      <button className="outline-link" type="button" disabled={saving} onClick={() => recordRevenueDecision(stream, "rejected")}>Reject revenue</button>
                    </div>
                  </div>
                </div>
              ))}
            </article>}
            {activeReviewSection === "revenue" && <article className="portal-record-card">
              <h2>Submitted document references</h2>
              {application.documents.map((document) => (
                <p key={document.id}><strong>{document.label}</strong> · {document.status.replaceAll("_", " ")} · {document.evidenceReference || "No reference provided"}{document.reviewerNote ? ` · Reviewer note: ${document.reviewerNote}` : ""}</p>
              ))}
              <p className="field-help">References are metadata; the prototype does not store or verify uploaded files.</p>
            </article>}
            {activeReviewSection === "decision" && <article className="portal-record-card">
              <h2>Application decision</h2>
              <label>Reason for this reviewer action (required)
                <textarea required minLength="5" maxLength="1000" value={reason} onChange={(event) => setReason(event.target.value)} />
              </label>
              <div className="reviewer-action-row">
                <button className="outline-link" type="button" disabled={saving} onClick={() => recordApplicationDecision("approved")}>Approve and issue active policy</button>
                <button className="outline-link" type="button" disabled={saving} onClick={() => recordApplicationDecision("needs_clarification")}>Request clarification</button>
                <button className="outline-link" type="button" disabled={saving} onClick={() => recordApplicationDecision("rejected")}>Reject application</button>
              </div>
              <p className="portal-prototype-notice">Approval requires the current saved risk assessment and premium breakdown. It issues a prototype policy record with the displayed financial snapshot; it does not activate insurance cover or process payment.</p>
              {application.reviewOutcome && <p>Latest decision: <strong>{application.reviewOutcome.decision.replaceAll("_", " ")}</strong> · {application.reviewOutcome.reason} · reviewer {application.reviewOutcome.reviewerId} · {date(application.reviewOutcome.occurredAt)}</p>}
              <h3>Decision & response history</h3>
              {applicationHistory.length ? (
                <div className="clarification-history">
                  {applicationHistory.map((entry) => (
                    <article className={`clarification-history-entry ${entry.kind}`} key={entry.id}>
                      <strong>{entry.label}</strong>
                      <p>{entry.message}</p>
                      {entry.kind === "reviewer" && <small>Reviewer {entry.reviewerId}</small>}
                      {entry.kind === "customer" && entry.evidenceReferences?.length > 0 && (
                        <p>Evidence references: {entry.evidenceReferences.join(", ")}</p>
                      )}
                      <time dateTime={entry.occurredAt}>{date(entry.occurredAt)}</time>
                    </article>
                  ))}
                </div>
              ) : <p>No reviewer decisions have been recorded.</p>}
            </article>}
          </section>
        )}
      </main>
    </PageFrame>
  );
}

function BoxOfficeUnderwritingPage({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const [applications, setApplications] = useState([]);
  const [configurations, setConfigurations] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState({});
  const [selectedStatuses, setSelectedStatuses] = useState({});
  const [selectedConfigurationVersions, setSelectedConfigurationVersions] = useState({});
  const [calculationInputs, setCalculationInputs] = useState({});
  const [acceptedRevenueInputs, setAcceptedRevenueInputs] = useState({});

  async function loadApplications() {
    setLoading(true);
    setError("");
    try {
      const [result, configurationResult] = await Promise.all([
        apiRequest("underwriting/box-office/applications"),
        apiRequest("underwriting/box-office/calculation-configurations"),
      ]);
      setApplications(result.applications);
      setConfigurations(configurationResult.configurations);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadApplications(); }, []);

  async function updateReview(applicationId) {
    setError("");
    try {
      const { application } = await apiRequest(
        `underwriting/box-office/applications/${encodeURIComponent(applicationId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            status: selectedStatuses[applicationId] ?? "underwriting_review",
            reviewerNote: notes[applicationId] ?? "",
          }),
        },
      );
      setApplications((current) => current.map((item) => item.id === application.id ? application : item));
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function reviewDocument(applicationId, documentId, documentStatus) {
    setError("");
    try {
      const { application } = await apiRequest(
        `underwriting/box-office/applications/${encodeURIComponent(applicationId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            documentId,
            documentStatus,
            reviewerNote: notes[applicationId] ?? "",
          }),
        },
      );
      setApplications((current) => current.map((item) => item.id === application.id ? application : item));
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function reviewReleaseChange(applicationId, change, decision) {
    setError("");
    try {
      const { application } = await apiRequest(
        `underwriting/box-office/applications/${encodeURIComponent(applicationId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            releaseChangeRequestId: change.requestedAt,
            decision,
            reviewerNote: notes[applicationId] ?? "",
          }),
        },
      );
      setApplications((current) => current.map((item) => item.id === application.id ? application : item));
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function reviewRevenue(applicationId, stream, decision) {
    setError("");
    try {
      const values = {
        revenueEntryId: stream.id,
        decision,
        reviewerNote: notes[applicationId] ?? "",
      };
      if (decision === "accepted") {
        const acceptedAmount = acceptedRevenueInputs[stream.id];
        values.acceptedNetRevenueRupees = acceptedAmount === undefined || acceptedAmount === ""
          ? stream.declaredNetProducerRevenue
          : Number(acceptedAmount);
      }
      const { application } = await apiRequest(
        `underwriting/box-office/applications/${encodeURIComponent(applicationId)}`,
        { method: "PATCH", body: JSON.stringify(values) },
      );
      setApplications((current) => current.map((item) => item.id === application.id ? application : item));
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function saveCalculationDraft(applicationId) {
    setError("");
    try {
      const values = calculationInputs[applicationId] ?? {};
      const configurationVersion = selectedConfigurationVersions[applicationId] ?? configurations.at(-1)?.version;
      const configuration = configurations.find(({ version }) => version === configurationVersion);
      if (!configuration) throw new Error("Select an available calculation configuration.");
      await apiRequest(
        `underwriting/box-office/applications/${encodeURIComponent(applicationId)}/calculation-drafts`,
        {
          method: "POST",
          body: JSON.stringify({
            configurationVersion,
            currency: configuration.currency,
            benchmarkRupees: values.benchmarkRupees === undefined || values.benchmarkRupees === ""
              ? null
              : Number(values.benchmarkRupees),
            eligibleLossRupees: values.eligibleLossRupees === undefined || values.eligibleLossRupees === ""
              ? null
              : Number(values.eligibleLossRupees),
            reviewerNote: notes[applicationId] ?? "",
          }),
        },
      );
      await loadApplications();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <PageFrame onNotice={onNotice} onChooseProduct={onChooseProduct} menuOpen={menuOpen} setMenuOpen={setMenuOpen}>
      <main className="coverage-content account-content">
        <div className="quote-page-heading"><p className="section-eyebrow">RESTRICTED REVIEWER AREA</p><h1>Box Office underwriting</h1></div>
        {loading && <p className="loading-message">Loading applications…</p>}
        {error && <div><p className="form-error" role="alert">{error}</p><button className="outline-link" type="button" onClick={loadApplications}>Retry</button></div>}
        {applications.map((application) => (
          <article className="owned-quote-card underwriting-card" key={application.id}>
            <div><p className="section-eyebrow">{application.id} · {application.status}</p><h2>{application.film.title}</h2><p>{application.applicant.name} · {application.applicant.email} · {application.film.territory} · release {application.release.theatricalDate}</p>
              <ul className="detail-bullets">{application.documents.map((document) => <li key={document.id}>{document.label}: {document.status}{document.evidenceReference ? ` (${document.evidenceReference})` : ""}</li>)}</ul>
            </div>
            <label>Review status<select value={selectedStatuses[application.id] ?? "underwriting_review"} onChange={(event) => setSelectedStatuses((current) => ({ ...current, [application.id]: event.target.value }))}><option value="document_review">Document review</option><option value="additional_information_required">Additional information required</option><option value="underwriting_review">Underwriting review</option><option value="declined">Declined (human decision)</option><option value="withdrawn">Withdrawn</option></select></label>
            <label>Reviewer reason (required for decisions)<textarea required minLength="5" maxLength="1000" value={notes[application.id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [application.id]: event.target.value }))} /></label>
            <button className="outline-link" type="button" onClick={() => updateReview(application.id)}>Record review status</button>
            <h3>Revenue review</h3>
            <p className="field-help">Applicant declarations and reference metadata are not evidence verification. Accept/reject and verification are separate reviewer actions.</p>
            {application.revenueStreams.map((stream) => (
              <div className="review-document-row" key={stream.id}>
                <div>
                  <strong>{stream.category.replaceAll("_", " ")} · {stream.currency} · {stream.territory}</strong>
                  <p>Agreement {stream.agreementReference}; evidence reference: {stream.evidenceReference || "not supplied"}</p>
                  <p>Declared net {formatOptionalMoney(stream.declaredNetProducerRevenue, stream.currency)}; accepted {formatOptionalMoney(stream.reviewerAcceptedNetRevenueRupees, stream.currency, "not accepted")}; verified {formatOptionalMoney(stream.verifiedNetProducerRevenueRupees, stream.currency, "not verified")}</p>
                  <p>Status: {stream.acceptanceStatus.replaceAll("_", " ")} / {stream.verificationStatus.replaceAll("_", " ")}</p>
                  <label>Accepted net (max {stream.declaredNetProducerRevenue} {stream.currency})<input type="number" min="0" max={stream.declaredNetProducerRevenue} step="1" value={acceptedRevenueInputs[stream.id] ?? stream.declaredNetProducerRevenue} onChange={(event) => setAcceptedRevenueInputs((current) => ({ ...current, [stream.id]: event.target.value }))} /></label>
                  <button className="outline-link" type="button" onClick={() => reviewRevenue(application.id, stream, "accepted")}>Accept</button>
                  <button className="outline-link" type="button" onClick={() => reviewRevenue(application.id, stream, "rejected")}>Exclude</button>
                  <button className="outline-link" type="button" onClick={() => reviewRevenue(application.id, stream, "needs_clarification")}>Request clarification</button>
                  <button className="outline-link" type="button" onClick={() => reviewRevenue(application.id, stream, "verified")}>Verify evidence and revenue</button>
                  <button className="outline-link" type="button" onClick={() => reviewRevenue(application.id, stream, "unverified")}>Revoke verification</button>
                  {(stream.reviewHistory ?? []).map((decision, index) => <p key={`${decision.occurredAt}-${index}`}>{decision.decision} by {decision.reviewerId} · {decision.reason} · {new Date(decision.occurredAt).toLocaleString()}</p>)}
                </div>
              </div>
            ))}
            <h3>Document evidence decisions</h3>
            {application.documents.map((document) => (
              <div className="review-document-row" key={document.id}>
                <span>{document.label} — {document.status}</span>
                <select aria-label={`Review ${document.label}`} value={document.status === "submitted" ? "under_review" : document.status} onChange={(event) => reviewDocument(application.id, document.id, event.target.value)} disabled={document.status === "not_submitted"}>
                  <option value="under_review">Under review</option>
                  <option value="more_information_required">More information required</option>
                  <option value="verified">Verified by reviewer</option>
                  <option value="rejected">Rejected by reviewer</option>
                </select>
              </div>
            ))}
            {(application.releaseDateChangeRequests ?? []).filter((change) => change.status === "pending_human_review").map((change) => (
              <div className="review-document-row" key={change.requestedAt}>
                <span>Release {change.type}: {change.previousDate} to {change.proposedDate} — {change.reason}</span>
                <button className="outline-link" type="button" onClick={() => reviewReleaseChange(application.id, change, "accepted")}>Accept date change</button>
                <button className="outline-link" type="button" onClick={() => reviewReleaseChange(application.id, change, "declined")}>Decline date change</button>
              </div>
            ))}
            <h3>Illustrative calculation draft</h3>
            <p className="field-help">Premium figures are calculated from the saved production budget and risk assessment on the server. The selected configuration applies only to the separate revenue illustration; no deductible is added to the premium.</p>
            {application.riskBasedPremiumCalculations?.length ? (
              <p className="reviewer-methodology-note">
                Premium source: {application.riskBasedPremiumCalculations.at(-1).riskAssessment.riskCategory} risk · score {application.riskBasedPremiumCalculations.at(-1).riskAssessment.riskScore}/100 · risk loading {(application.riskBasedPremiumCalculations.at(-1).riskLoadingRate * 100).toFixed(2)}% · calculated from saved budget {formatINR(application.riskBasedPremiumCalculations.at(-1).approvedProductionBudgetRupees)}.
              </p>
            ) : (
              <p className="form-error" role="status">
                No saved assessed-risk premium is available. <Link className="text-link" to={`/reviewer/box-office/${encodeURIComponent(application.id)}`}>Open risk review</Link>, run the assessment, and save its premium calculation first.
              </p>
            )}
            <label>Calculation configuration version<select value={selectedConfigurationVersions[application.id] ?? configurations.at(-1)?.version ?? ""} onChange={(event) => setSelectedConfigurationVersions((current) => ({ ...current, [application.id]: event.target.value }))}>{configurations.map((configuration) => <option key={configuration.version} value={configuration.version}>{configuration.version} · {configuration.currency}</option>)}</select></label>
            {(() => {
              const version = selectedConfigurationVersions[application.id] ?? configurations.at(-1)?.version;
              const configuration = configurations.find(({ version: itemVersion }) => itemVersion === version);
              const values = calculationInputs[application.id] ?? {};
              if (!configuration) return <p className="field-help">No retained calculation configuration is available.</p>;
              const setCalculationInput = (key, value) => setCalculationInputs((current) => ({
                ...current,
                [application.id]: { ...current[application.id], [key]: value },
              }));
              return (
            <div className="form-grid">
              <p>Production budget used for premium calculation: <strong>{formatINR(application.approvedProductionBudgetRupees ?? application.film.productionBudgetRupees)}</strong> (read from this saved application).</p>
              <label>Hypothetical benchmark ({configuration.currency})<input type="number" min="1" step="1" value={values.benchmarkRupees ?? ""} onChange={(event) => setCalculationInput("benchmarkRupees", event.target.value)} /></label>
              <label>Candidate eligible loss ({configuration.currency}; remains unverified)<input type="number" min="0" step="1" value={values.eligibleLossRupees ?? ""} onChange={(event) => setCalculationInput("eligibleLossRupees", event.target.value)} /></label>
            </div>
              );
            })()}
            <button className="outline-link" type="button" disabled={!application.riskBasedPremiumCalculations?.length} onClick={() => saveCalculationDraft(application.id)}>Calculate and save draft</button>
            {(application.calculationDrafts ?? []).map((draft) => (
              <p key={draft.id}>Saved draft {draft.configurationVersion}: {formatINR(draft.premiumEstimate.estimatedPremiumRupees)} illustrative premium · {draft.shortfallCalculation.status.replaceAll("_", " ")} · {draft.decision.reason}</p>
            ))}
            <p className="field-help">Candidate loss is not verified; no claim decision or payout is calculated. This separate illustration does not change policy terms or premium inputs.</p>
          </article>
        ))}
      </main>
    </PageFrame>
  );
}

function NotFoundPage({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  return (
    <PageFrame
      onNotice={onNotice}
      onChooseProduct={onChooseProduct}
      menuOpen={menuOpen}
      setMenuOpen={setMenuOpen}
    >
      <main className="coverage-content not-found">
        <p className="section-eyebrow">NOTHING ON THIS REEL</p>
        <h1>That page isn't here.</h1>
        <p>Use the link below to return to the CineShield homepage.</p>
        <Link className="detail-button" to="/">
          Return home <span aria-hidden="true">→</span>
        </Link>
      </main>
    </PageFrame>
  );
}

function RouteAccessLoading({ children }) {
  return <main className="portal-route-loading" role="status">{children}</main>;
}

function CustomerRoute() {
  const { user, authLoading } = useContext(AuthContext);
  const location = useLocation();

  if (authLoading) {
    return <RouteAccessLoading>Restoring your customer session…</RouteAccessLoading>;
  }
  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: { pathname: location.pathname, search: location.search, hash: location.hash } }}
      />
    );
  }
  if (user.role !== "customer") {
    return <Navigate to="/reviewer/box-office" replace />;
  }
  return <Outlet />;
}

function ReviewerRoute() {
  const { user, authLoading } = useContext(AuthContext);
  const location = useLocation();
  const reviewerRoles = ["reviewer", "underwriter", "admin"];

  if (authLoading) {
    return <RouteAccessLoading>Restoring your reviewer session…</RouteAccessLoading>;
  }
  if (!user) {
    return <Navigate to="/reviewer/login" replace state={{ from: location.pathname }} />;
  }
  if (!reviewerRoles.includes(user.role)) {
    return <Navigate to="/dashboard" replace />;
  }
  return <Outlet />;
}

function AppRoutes({ onNotice, onChooseProduct, menuOpen, setMenuOpen }) {
  const pageProps = { onNotice, onChooseProduct, menuOpen, setMenuOpen };

  return (
    <Routes>
      <Route path="/" element={<HomePage {...pageProps} />} />
      <Route
        path="/coverage/production"
        element={<ProductionOverview {...pageProps} />}
      />
      {productionPlans.map((plan) => (
        <Route
          key={plan.slug}
          path={`/coverage/${plan.slug}`}
          element={<ProductionPlanDetail {...pageProps} plan={plan} />}
        />
      ))}
      <Route
        path="/coverage/box-office"
        element={<BoxOfficeProductLanding {...pageProps} />}
      />
      <Route
        path="/quote/production"
        element={<QuotePage {...pageProps} />}
      />
      <Route
        path="/quote/box-office"
        element={<BoxOfficeApplicationPage {...pageProps} />}
      />
      <Route path="/login" element={<LoginPage {...pageProps} />} />
      <Route path="/register" element={<LoginPage {...pageProps} />} />
      <Route path="/reviewer/login" element={<ReviewerLoginPage {...pageProps} />} />
      <Route path="/reviewer/register" element={<ReviewerRegisterPage {...pageProps} />} />
      <Route element={<CustomerRoute />}>
        <Route path="/dashboard/*" element={<CustomerDashboardPage {...pageProps} />} />
        <Route path="/quotes" element={<MyQuotesPage {...pageProps} />} />
        <Route path="/quotes/:quoteId" element={<QuoteDetailPage {...pageProps} />} />
        <Route
          path="/box-office/applications"
          element={<BoxOfficeApplicationsPage {...pageProps} />}
        />
        <Route
          path="/box-office/applications/:applicationId"
          element={<BoxOfficeApplicationDetailPage {...pageProps} />}
        />
      </Route>
      <Route element={<ReviewerRoute />}>
        <Route
          path="/underwriting/box-office"
          element={<BoxOfficeUnderwritingPage {...pageProps} />}
        />
        <Route
          path="/reviewer/box-office"
          element={<ReviewerPortalPage {...pageProps} />}
        />
        <Route
          path="/reviewer/box-office/claims"
          element={<ReviewerClaimsPage {...pageProps} />}
        />
        <Route
          path="/reviewer/box-office/:applicationId"
          element={<ReviewerPortalPage {...pageProps} />}
        />
      </Route>
      <Route path="*" element={<NotFoundPage {...pageProps} />} />
    </Routes>
  );
}

function CineShieldApp() {
  const location = useLocation();
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [chooserOpen, setChooserOpen] = useState(false);
  const noticeTimeout = useRef(null);

  useEffect(() => {
    let active = true;
    apiRequest("auth/me")
      .then(({ user: currentUser }) => {
        if (active) setUser(currentUser);
      })
      .catch((error) => {
        if (active && error.status === 401) setUser(null);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    const handleExpiredSession = () => setUser(null);
    window.addEventListener("cineshield:session-expired", handleExpiredSession);
    return () => {
      active = false;
      window.removeEventListener("cineshield:session-expired", handleExpiredSession);
    };
  }, []);

  useEffect(() => {
    const plan = getProductionPlan(location.pathname.split("/").pop());
    const pageTitle = plan
      ? `${plan.name} | ${baseTitle}`
      : location.pathname === "/coverage/production"
        ? `CineShield Production | ${baseTitle}`
        : location.pathname === "/coverage/box-office"
          ? `CineShield Box Office | ${baseTitle}`
          : location.pathname === "/"
            ? baseTitle
            : location.pathname === "/quote/production"
              ? `Production quote request | ${baseTitle}`
              : location.pathname === "/quote/box-office"
                ? `Box Office application | ${baseTitle}`
                : ["/login", "/register"].includes(location.pathname)
                  ? `Sign in | ${baseTitle}`
                  : ["/reviewer/login", "/reviewer/register"].includes(location.pathname)
                      ? `${location.pathname.endsWith("/register") ? "Reviewer registration" : "Reviewer sign in"} | ${baseTitle}`
                  : location.pathname.startsWith("/dashboard")
                    ? `Customer dashboard | ${baseTitle}`
                  : location.pathname.startsWith("/quotes")
                    ? `My quote requests | ${baseTitle}`
                    : location.pathname.startsWith("/box-office/applications")
                      ? `My Box Office applications | ${baseTitle}`
                      : location.pathname.startsWith("/reviewer/box-office")
                        ? `Box Office reviewer portal | ${baseTitle}`
                        : location.pathname.startsWith("/underwriting/box-office")
                        ? `Box Office underwriting | ${baseTitle}`
                    : `Page not found | ${baseTitle}`;

    document.title = pageTitle;
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute(
        "content",
        "Production quote requests and a separate CineShield Box Office academic application prototype. Box Office submissions are for human review and do not provide coverage.",
      );
  }, [location.pathname]);

  useEffect(
    () => () => window.clearTimeout(noticeTimeout.current),
    [],
  );

  function showNotice(message) {
    setNotice(message);
    window.clearTimeout(noticeTimeout.current);
    noticeTimeout.current = window.setTimeout(() => setNotice(""), 4500);
  }

  function openProductChooser() {
    setMenuOpen(false);
    setChooserOpen(true);
  }

  function closeProductChooser() {
    setChooserOpen(false);
  }

  useEffect(() => {
    setMenuOpen(false);
    setNotice("");
  }, [location.pathname]);

  return (
    <AuthContext.Provider value={{ user, setUser, authLoading }}>
      <BrowserRouterContent
        onNotice={showNotice}
        onChooseProduct={openProductChooser}
        onCloseChooser={closeProductChooser}
        notice={notice}
        chooserOpen={chooserOpen}
        menuOpen={menuOpen}
        setMenuOpen={setMenuOpen}
      />
    </AuthContext.Provider>
  );
}

function BrowserRouterContent({
  onNotice,
  onChooseProduct,
  onCloseChooser,
  notice,
  chooserOpen,
  menuOpen,
  setMenuOpen,
}) {
  return (
    <>
      <AppRoutes
        onNotice={onNotice}
        onChooseProduct={onChooseProduct}
        menuOpen={menuOpen}
        setMenuOpen={setMenuOpen}
      />
      {chooserOpen && <ProductChooser onClose={onCloseChooser} />}
      {notice && (
        <div className="prototype-notice" role="status" aria-live="polite">
          <span>{notice}</span>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => onNotice("")}
          >
            ×
          </button>
        </div>
      )}
    </>
  );
}

function App() {
  return (
    <BrowserRouter>
      <CineShieldApp />
    </BrowserRouter>
  );
}

export default App;
