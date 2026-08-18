import { KindPage } from '../../components/KindPage.tsx';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Sounds — Cusp' };

export default function SoundsPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  return (
    <KindPage
      kind="sound"
      searchParams={searchParams}
      title="Sounds"
      lede="Tracks ranked by whether the window is still open, not by how loud they already are. Press play to judge one in two seconds."
      note="Sourced from Apple Music Most Played across 27 storefronts and the Deezer global chart, with previews and release dates from iTunes. Release age matters: a catalogue track charting steadily is furniture, not a trend, and is scored down unless it is measurably climbing again — in which case it is flagged as a revival, where the competition is far thinner than for a new release."
    />
  );
}
