/** A compact, optional explanation shared by the built HTML and the interactive page. */
export function SearchPageInfo({ title, description, linkText }: { title: string; description: string; linkText: string }) {
  return <details className="card about" data-testid="search-page-info">
    <summary><i className="pi pi-info-circle" aria-hidden="true" /><h1>{title}</h1><i className="pi pi-chevron-down about-chevron" aria-hidden="true" /></summary>
    <p className="about-intro">{description}</p>
    <p><a href="/">{linkText}</a></p>
  </details>;
}
