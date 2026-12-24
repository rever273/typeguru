/** the palette's pictures still wanted: `first` (the block in hand, the recent ones), then the list */
export interface IconWish {
    first: readonly string[];
    list: readonly string[];
}
/** which picture to draw next: `first`, then the cards on the screen now, then the list on from there, then its beginning */
export function nextIcon(wish: IconWish, inView: ReadonlySet<string>, remaining: ReadonlySet<string>): string | undefined {
    const wanted = (id: string) => remaining.has(id);
    const seen = wish.list.findIndex((id) => inView.has(id));
    return wish.first.find(wanted) ?? wish.list.find((id) => inView.has(id) && wanted(id)) ?? wish.list.slice(Math.max(0, seen)).find(wanted) ?? wish.list.find(wanted);
}
