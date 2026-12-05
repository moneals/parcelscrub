import type { MouseEvent, ReactNode } from 'react';
import { useHref, useNavigate } from 'react-router-dom';
import { Link, type LinkProps } from '@fluentui/react-components';

/** href + client-side navigation handler for any anchor-like Fluent primitive (Link, Button as="a"). */
export function useRouterLink(to: string) {
  const navigate = useNavigate();
  const href = useHref(to);
  const onClick = (e: MouseEvent<HTMLElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
  return { href, onClick };
}

interface AppLinkProps {
  to: string;
  children: ReactNode;
  appearance?: LinkProps['appearance'];
  inline?: boolean;
  className?: string;
  'aria-label'?: string;
}

/** Fluent `<Link>` that navigates with React Router. */
export function AppLink({ to, children, ...rest }: AppLinkProps) {
  const { href, onClick } = useRouterLink(to);
  return (
    <Link {...rest} href={href} onClick={onClick}>
      {children}
    </Link>
  );
}
