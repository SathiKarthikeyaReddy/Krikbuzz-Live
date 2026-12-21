export function MatchSkeleton() {
  return (
    <div className="stack" aria-busy="true" aria-label="Loading match">
      <div className="skeleton skeleton--score" />
      <div className="skeleton skeleton--row" />
      <div className="skeleton skeleton--row" />
      <div className="skeleton skeleton--row" />
    </div>
  );
}
