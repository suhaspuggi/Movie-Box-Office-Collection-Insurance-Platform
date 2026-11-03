const quotePaths = new Set(["/quote/production", "/quote/box-office"]);
const customerPaths = [
  /^\/dashboard(?:\/[^?#]*)?$/,
  /^\/quotes(?:\/[^?#]*)?$/,
  /^\/box-office\/applications(?:\/[^?#]*)?$/,
];

export function getSafeApplicationDestination(value) {
  if (!value || typeof value !== "object" || typeof value.pathname !== "string") {
    return null;
  }

  const { pathname, search = "", hash = "" } = value;
  if (
    !(
      quotePaths.has(pathname) ||
      customerPaths.some((pattern) => pattern.test(pathname))
    ) ||
    typeof search !== "string" ||
    (search !== "" && !search.startsWith("?")) ||
    typeof hash !== "string" ||
    (hash !== "" && !hash.startsWith("#")) ||
    /[\r\n\\]/.test(`${pathname}${search}${hash}`)
  ) {
    return null;
  }

  return { pathname, search, hash };
}

export function getQuoteNavigationTarget(user, destination, authLoading = false) {
  const safeDestination = getSafeApplicationDestination(destination) ?? {
    pathname: "/quote/production",
    search: "",
    hash: "",
  };

  return user || authLoading
    ? safeDestination
    : { pathname: "/login", state: { from: safeDestination } };
}

export function getPostLoginDestination(value) {
  return getSafeApplicationDestination(value) ?? "/dashboard";
}
