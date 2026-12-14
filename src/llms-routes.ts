import type { Express, Response } from 'express';
import { environment } from './environments/environment';
import type { Session, Settings, Speaker } from './app/shared/data.service';
import { sessionUrl, speakerUrl } from './app/shared/event-data';
import {
  LiveContent,
  liveContent,
  llmsTxt,
  sessionMarkdown,
  speakerMarkdown,
} from './app/shared/llms';
import { publicDatabase, readJson } from './server-helpers';

/**
 * The site as Markdown, for AI assistants and other tools that read text rather than pages (see
 * app/shared/llms.ts): /llms.txt indexes the event, and each published speaker and session has a
 * copy at its page's address plus ".md". Unpublished speakers and sessions answer 404, as their
 * pages do.
 */
export function addLlmsRoutes(app: Express) {
  let cached: { at: number; value: Promise<LiveContent> } | undefined;

  /** Cached briefly, so a crawler fetching every file reads the database once, not once per file. */
  const load = () => {
    if (!cached || Date.now() - cached.at > 60_000) {
      const year = `devfest${environment.year}`;
      const value = Promise.all([
        readJson<Record<string, Session> | null>(publicDatabase(`${year}/schedule`)),
        readJson<Record<string, Speaker> | null>(publicDatabase(`${year}/speakers`)),
        readJson<Settings | null>(publicDatabase(`${year}/settings`)),
      ])
        .then(([schedule, speakers, settings]) => liveContent(schedule, speakers, settings))
        .catch((error) => {
          cached = undefined;
          throw error;
        });
      cached = { at: Date.now(), value };
    }
    return cached.value;
  };

  /** Sends Markdown; `canonical` is the page it's a copy of, so search engines index that one. */
  const send = (res: Response, body: string, canonical?: string) => {
    // Short, so a newly published or edited speaker or session shows up within minutes.
    res.set('Cache-Control', 'public, max-age=300');
    if (canonical) res.set('Link', `<${canonical}>; rel="canonical"`);
    res.type('text/markdown; charset=utf-8').send(body);
  };

  app.get('/llms.txt', async (_req, res) => {
    try {
      send(res, llmsTxt(await load()));
    } catch (error) {
      console.error('Error building llms.txt:', error);
      res.status(500).type('text/plain').send('Error building llms.txt');
    }
  });

  /** /speakers/<key>/<slug>.md and /schedule/<key>/<slug>.md; anything else is a page. */
  app.get(['/speakers/:key/:file', '/schedule/:key/:file'], async (req, res, next) => {
    if (!String(req.params['file']).endsWith('.md')) {
      next();
      return;
    }
    try {
      const content = await load();
      // The key decides, as on the pages, so a link still works after a rename changes the slug.
      const key = req.params['key'];
      if (req.path.startsWith('/speakers/')) {
        const speaker = content.speakers.find((item) => item.$key === key);
        if (speaker) return send(res, speakerMarkdown(speaker, content), speakerUrl(speaker));
      } else {
        const session = content.sessions.find((item) => item.$key === key);
        if (session) return send(res, sessionMarkdown(session, content), sessionUrl(session));
      }
      res.status(404).type('text/plain').send('Not found');
    } catch (error) {
      console.error('Error building Markdown page:', error);
      res.status(500).type('text/plain').send('Error building this page');
    }
  });
}
