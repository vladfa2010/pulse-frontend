export function displayNewsSource(article: {
  source?: string | null
  all_sources?: string[] | null
  url?: string | null
}): string {
  if (article.source === 'proactive') {
    const domain = article.all_sources?.find((s) => typeof s === 'string' && s.trim())
    if (domain) return `Радар · ${domain}`
    try {
      if (article.url) return `Радар · ${new URL(article.url).hostname.replace(/^www\./, '')}`
    } catch { /* ignore */ }
    return 'Радар'
  }
  return article.source || ''
}
