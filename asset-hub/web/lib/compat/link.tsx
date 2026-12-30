import * as React from "react";
import { Link as RouterLink, type LinkProps } from "react-router-dom";

const BASE_PATH = "/apps/asset-hub";

export type AppLinkProps = Omit<LinkProps, "to"> & {
  href: string;
};

function normalizeInternalHref(href: string): string {
  if (href.startsWith(BASE_PATH + "/")) {
    return href.slice(BASE_PATH.length);
  }
  if (href === BASE_PATH) {
    return "/";
  }
  return href;
}

const Link = React.forwardRef<HTMLAnchorElement, AppLinkProps>(function Link(
  { href, target, rel, ...rest },
  ref,
) {
  const isExternal =
    href.startsWith("http://") ||
    href.startsWith("https://") ||
    href.startsWith("mailto:") ||
    href.startsWith("tel:");

  if (isExternal || target === "_blank") {
    const safeRel = target === "_blank" ? rel ?? "noopener noreferrer" : rel;
    return <a ref={ref} href={href} target={target} rel={safeRel} {...rest} />;
  }

  return (
    <RouterLink
      ref={ref}
      to={normalizeInternalHref(href)}
      target={target}
      rel={rel}
      {...rest}
    />
  );
});

export default Link;
