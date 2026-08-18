import { KindPage } from '../../components/KindPage.tsx';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Topics — Cusp' };

export default function TopicsPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  return (
    <KindPage
      kind="topic"
      searchParams={searchParams}
      title="Topics"
      lede="What people are searching for and reading about — the demand side. A spike in attention with thin supply is the clearest brief there is."
      note="Sourced from Google Trends daily searches and Wikimedia pageviews. Wikipedia is the only source here that returns real history, so most topics carry 60 days of measured daily counts — which is why their direction is marked measured rather than inferred, and why their confidence runs higher than a chart signal on a fresh install."
    />
  );
}
