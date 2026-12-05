import { useLocation } from 'react-router-dom';
import { Button } from '@fluentui/react-components';
import { MapRegular, SearchRegular } from '@fluentui/react-icons';
import { useRouterLink } from '../components/AppLink';
import { EmptyState } from '../components/StateViews';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export function NotFoundPage() {
  const { pathname } = useLocation();
  const searchLink = useRouterLink('/');
  useDocumentTitle('Page not found');
  return (
    <EmptyState
      icon={<MapRegular />}
      title="We couldn't find that page"
      body={`Nothing lives at ${pathname}. Search by address, BIN, or violation number to find the record you need.`}
      action={
        <Button appearance="primary" icon={<SearchRegular />} as="a" {...searchLink}>
          Search NYC buildings
        </Button>
      }
    />
  );
}
