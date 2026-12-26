/** A place in Top: the first three as digits built of gold, silver and copper blocks (public/blocks), the others as plain numbers. */
export function Place({ place, size }: { place: number | undefined; size: number }) {
  if (place === undefined || place > 3) return place ?? "—";
  return <img className="place-blocks" src={`/blocks/digit_${place}.webp`} alt={String(place)} width={size} height={size} />;
}
