import { KindPage } from '../../components/KindPage.tsx';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Formats — Cusp' };

export default function CommunitiesPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  return (
    <KindPage
      kind="community"
      searchParams={searchParams}
      title="Formats"
      lede="How attention is being shaped right now — the joke structure, the edit, the argument. Charts tell you what has attention; this tells you what to actually make."
      note="Sourced from public Reddit feeds, read serially to stay inside an aggressive anonymous rate limit. This is the thinnest source in the product and it is the first to time out under load — when it is missing, the Sources page will say so rather than the page quietly showing less."
    />
  );
}
