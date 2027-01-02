import { Component, computed, inject, resource, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { get } from 'firebase/database';

import { AuthService } from '../realtime-data/auth.service';
import { DataService, Session, Speaker, SpeakerInvite } from '../shared/data.service';
import { inviteLink } from '../speaker-invite/invite-email';
import {
  ChecklistItem,
  organizerTodos,
  SpeakerChecklist,
  speakerChecklist,
  titleDone,
} from '../speaker-invite/speaker-checklist';
import { SpeakerEditLinkComponent } from '../main/speaker-edit-link.component';
import { slugify } from '../shared/slug';
import { PublishStatusComponent } from './publish-status.component';
import { PublishingService } from './publishing.service';
import { SpeakerInviteFormComponent } from './speaker-invite-form.component';

type Filter = 'all' | 'not-ready' | 'ready' | 'unpublished' | 'published';

/** The counts across the top, each also a filter: what most speakers are still missing. */
type Need = 'photo' | 'bio' | 'links' | 'talk' | 'time';

interface Row {
  speaker: Speaker;
  sessions: Session[];
  checklist: SpeakerChecklist;
  /** The speaker's open items, named for organizers, with the talk when they have more than one. */
  speakerTodos: string[];
  organizerTodos: string[];
  /** Per session: where the speaker stands on confirming its time. */
  times: { session: Session; label: string; state: 'confirmed' | 'changed' | 'missing' | 'none' }[];
  needs: Set<Need>;
  invite?: SpeakerInvite;
  haystack: string;
}

const NEEDS: { value: Need; label: string }[] = [
  { value: 'photo', label: 'Need a headshot' },
  { value: 'bio', label: 'Need a bio' },
  { value: 'links', label: 'Need a link' },
  { value: 'talk', label: 'Talk to write' },
  { value: 'time', label: 'Time not confirmed' },
];

/** Which of the top counts a speaker's open item falls under. */
function needOf(item: ChecklistItem): Need | undefined {
  if (item.id === 'photo' || item.id === 'bio' || item.id === 'links') return item.id;
  if (item.id.startsWith('title-') || item.id.startsWith('description-')) return 'talk';
  if (item.id.startsWith('time-')) return 'time';
  return undefined;
}

/**
 * Every speaker, with what they still need to do on their speaker checklist and what organizers
 * still owe them, so we know who to nudge. Also where speakers are added, invited, and published.
 * Speakers are edited in the speaker editor, which comes
 * back here.
 */
@Component({
  selector: 'app-speakers-admin',
  template: `
    <div class="page-header">
      <div>
        <h2>Speakers</h2>
        <p class="muted">
          Every speaker, what's left on their checklist, and what we still owe them.
        </p>
      </div>
      <div class="actions">
        <a mat-stroked-button routerLink="/admin/speakers/new/edit" [state]="returnTo"
          >Add without inviting</a
        >
        <button
          mat-flat-button
          type="button"
          [attr.aria-expanded]="inviting()"
          (click)="inviting.set(!inviting())"
        >
          Invite speaker
        </button>
      </div>
    </div>

    @if (inviting()) {
      <app-speaker-invite-form (closed)="inviting.set(false); invites.reload()" />
    }
    <app-publish-status />

    <div class="tiles">
      <div class="tile">
        <span class="label">Speakers</span>
        <span class="value">{{ rows().length }}</span>
        <span class="note">{{ readyCount() }} ready</span>
      </div>
      @for (need of needs; track need.value) {
        <button
          type="button"
          class="tile need"
          [class.selected]="need.value === needFilter()"
          [attr.aria-pressed]="need.value === needFilter()"
          (click)="toggleNeed(need.value)"
        >
          <span class="label">{{ need.label }}</span>
          <span class="value">{{ needCounts()[need.value] }}</span>
          <span class="note">{{
            need.value === needFilter() ? 'Showing these' : 'Show these'
          }}</span>
        </button>
      }
    </div>

    <div class="toolbar">
      <div class="segmented" role="group" aria-label="Show speakers">
        @for (option of filters; track option.value) {
          <button
            type="button"
            [class.selected]="filter() === option.value"
            [attr.aria-pressed]="filter() === option.value"
            (click)="filter.set(option.value)"
          >
            {{ option.label }} <span class="count">{{ counts()[option.value] }}</span>
          </button>
        }
      </div>
      <label class="search">
        <span class="visually-hidden">Search speakers</span>
        <input
          type="search"
          placeholder="Search name, company or talk"
          [value]="search()"
          (input)="search.set($any($event.target).value)"
        />
      </label>
    </div>

    @if (invites.error()) {
      <p class="muted" role="status">
        Speaker links could not be loaded.
        <button type="button" mat-button (click)="invites.reload()">Try again</button>
      </p>
    }
    <p class="visually-hidden" role="status">{{ linkStatus() }}</p>

    <div class="table-wrap">
      <table class="data">
        <thead>
          <tr>
            <th scope="col" class="text">Speaker</th>
            <th scope="col" class="text">Talks</th>
            <th scope="col" class="text">Speaker to do</th>
            <th scope="col" class="text">Admins to do</th>
            <th scope="col" class="text">Time</th>
            <th scope="col" class="text">Last edited</th>
            <th scope="col" class="text">Speaker link</th>
          </tr>
        </thead>
        <tbody>
          @for (row of visible(); track row.speaker.$key) {
            <tr>
              <td class="text who">
                <a
                  class="person"
                  [routerLink]="['/admin/speakers', row.speaker.$key, 'edit']"
                  [state]="returnTo"
                >
                  @if (row.speaker.imageUrl) {
                    <img [src]="row.speaker.imageUrl" alt="" loading="lazy" />
                  } @else {
                    <span class="avatar" aria-hidden="true">{{ initials(row.speaker.name) }}</span>
                  }
                  <span>
                    <span class="name">{{ row.speaker.name || 'Unnamed speaker' }}</span>
                    @if (row.speaker.company) {
                      <span class="muted company">{{ row.speaker.company }}</span>
                    }
                  </span>
                </a>
                <span class="badge" [class.ok]="row.speaker.published">{{
                  row.speaker.published ? 'Published' : 'Unpublished'
                }}</span>
                <div class="row-actions">
                  @if (!row.speaker.published && row.speaker.name) {
                    <button
                      mat-button
                      type="button"
                      [disabled]="!!publishing.busy()"
                      [attr.aria-label]="'Publish ' + row.speaker.name"
                      (click)="publishing.publish('speakers', row.speaker)"
                    >
                      Publish
                    </button>
                  }
                  <a
                    mat-button
                    [routerLink]="['/speakers', row.speaker.$key, slugify(row.speaker.name)]"
                    [attr.aria-label]="
                      (row.speaker.published ? 'View page of ' : 'Preview page of ') +
                      (row.speaker.name || 'unnamed speaker')
                    "
                    >{{ row.speaker.published ? 'View page' : 'Preview' }}</a
                  >
                </div>
              </td>
              <td class="text">
                @for (session of row.sessions; track session.$key) {
                  <div class="talk">
                    <a
                      [routerLink]="['/admin/sessions', session.$key, 'edit']"
                      [state]="returnTo"
                      >{{ session.title || 'Untitled' }}</a
                    >
                    @if (!session.published) {
                      <span class="badge">Draft</span>
                    }
                  </div>
                } @empty {
                  <span class="muted">None</span>
                }
              </td>
              <td class="text">
                @if (row.speakerTodos.length) {
                  <ul class="todos">
                    @for (todo of row.speakerTodos; track todo) {
                      <li>{{ todo }}</li>
                    }
                  </ul>
                } @else {
                  <span class="ready">Ready</span>
                }
              </td>
              <td class="text">
                @if (row.organizerTodos.length) {
                  <ul class="todos">
                    @for (todo of row.organizerTodos; track todo) {
                      <li>{{ todo }}</li>
                    }
                  </ul>
                } @else {
                  <span class="muted">Nothing</span>
                }
              </td>
              <td class="text">
                @for (time of row.times; track time.session.$key) {
                  <div class="time" [class]="time.state">
                    {{ time.label }}
                    @if (row.times.length > 1) {
                      <span class="muted">· {{ time.session.title || 'Untitled' }}</span>
                    }
                  </div>
                } @empty {
                  <span class="muted">No talk</span>
                }
              </td>
              <td class="text">
                @if (row.speaker.updatedAt) {
                  {{ row.speaker.updatedAt | date: 'MMM d' }}
                } @else {
                  <span class="muted">Never</span>
                }
              </td>
              <td class="text">
                <app-speaker-edit-link
                  [speakerKey]="row.speaker.$key"
                  [name]="row.speaker.name || 'speaker'"
                  [link]="row.invite ? inviteLink(row.invite.$key) : undefined"
                  [copied]="!!row.invite && copied() === row.invite.$key"
                  [loading]="invites.isLoading()"
                  [failed]="!!invites.error()"
                  (copyLink)="copy(row.invite.$key, row.speaker.name || 'speaker')"
                />
              </td>
            </tr>
          } @empty {
            <tr>
              <td class="text muted" colspan="7" role="status">
                {{ search().trim() ? 'No speakers match your search.' : 'No speakers here.' }}
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styles: `
    .tile.need {
      align-items: flex-start;
      margin: 0;
      padding: 16px 20px;
      border: 1px solid transparent;
      border-radius: var(--admin-radius);
      background: var(--mat-sys-surface-container);
      color: var(--mat-sys-on-surface);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .tile.need:hover {
      background: var(--mat-sys-surface-container-high);
    }
    .tile.need.selected {
      border-color: var(--mat-sys-primary);
      background: var(--mat-sys-secondary-container);
    }
    .tile.need:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 12px 16px;
      align-items: center;
      margin-bottom: 16px;
    }
    .segmented {
      display: inline-flex;
      flex-wrap: wrap;
      border: 1px solid var(--mat-sys-outline);
      border-radius: 999px;
      overflow: hidden;
    }
    .segmented button {
      padding: 8px 16px;
      border: 0;
      border-left: 1px solid var(--mat-sys-outline);
      background: transparent;
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-label-large);
      cursor: pointer;
    }
    .segmented button:first-child {
      border-left: 0;
    }
    .segmented button.selected {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .segmented .count {
      margin-left: 4px;
      color: var(--mat-sys-on-surface-variant);
    }
    .search {
      flex: 1 1 240px;
      display: flex;
      justify-content: flex-end;
    }
    .search input {
      width: min(100%, 340px);
      padding: 10px 14px;
      border: 1px solid var(--mat-sys-outline);
      border-radius: 8px;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-body-medium);
    }
    td {
      vertical-align: top;
    }
    .who {
      min-width: 200px;
    }
    .person {
      display: flex;
      gap: 10px;
      align-items: center;
      text-decoration: none;
      color: inherit;
    }
    .person img,
    .avatar {
      flex: none;
      width: 36px;
      height: 36px;
      border-radius: 50%;
      object-fit: cover;
    }
    .avatar {
      display: grid;
      place-items: center;
      background: var(--mat-sys-surface-container-highest);
      font: var(--mat-sys-label-medium);
    }
    .name {
      display: block;
      font-weight: 600;
      color: var(--mat-sys-primary);
    }
    .company {
      display: block;
      font: var(--mat-sys-body-small);
    }
    .talk + .talk,
    .time + .time {
      margin-top: 6px;
    }
    .badge {
      display: inline-block;
      margin: 6px 0 0 46px;
      padding: 2px 10px;
      border-radius: 999px;
      font: var(--mat-sys-label-medium);
      white-space: nowrap;
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface-variant);
    }
    .row-actions {
      margin-left: 34px;
    }
    .talk .badge {
      margin: 0 0 0 6px;
    }
    .badge.ok {
      background: color-mix(in srgb, var(--admin-success) 18%, transparent);
      color: var(--admin-success);
    }
    .todos {
      margin: 0;
      padding-left: 18px;
    }
    .ready,
    .time.confirmed {
      color: var(--admin-success);
      font-weight: 600;
    }
    .time.changed {
      color: var(--mat-sys-error);
      font-weight: 600;
    }
    .time.none {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
  imports: [
    DatePipe,
    MatButtonModule,
    PublishStatusComponent,
    RouterLink,
    SpeakerEditLinkComponent,
    SpeakerInviteFormComponent,
  ],
  providers: [PublishingService],
})
export class SpeakersAdminComponent {
  private ds = inject(DataService);
  private auth = inject(AuthService);

  publishing = inject(PublishingService);
  slugify = slugify;
  inviting = signal(false);

  readonly returnTo = { returnTo: '/admin/speakers' };
  readonly needs = NEEDS;
  readonly inviteLink = inviteLink;
  readonly filters: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'not-ready', label: 'Not ready' },
    { value: 'ready', label: 'Ready' },
    { value: 'unpublished', label: 'Unpublished' },
    { value: 'published', label: 'Published' },
  ];

  filter = signal<Filter>('all');
  /** One of the top counts, picked to see just those speakers. */
  needFilter = signal<Need | undefined>(undefined);
  search = signal('');
  copied = signal<string | null>(null);
  linkStatus = signal('');

  /** Speaker links, which only admins can read. */
  invites = resource({
    params: () => this.auth.uid(),
    loader: async () => {
      const snapshot = await get(this.ds.ref('speakerInvites'));
      const invites: SpeakerInvite[] = [];
      snapshot.forEach((child) => {
        invites.push({ ...child.val(), $key: child.key });
      });
      return invites;
    },
  });

  /** Each speaker's newest invite. */
  private inviteBySpeaker = computed(() => {
    const latest = new Map<string, SpeakerInvite>();
    for (const invite of this.invites.hasValue() ? this.invites.value() : []) {
      const previous = latest.get(invite.speaker);
      if (!previous || (invite.createdAt ?? 0) > (previous.createdAt ?? 0)) {
        latest.set(invite.speaker, invite);
      }
    }
    return latest;
  });

  rows = computed<Row[]>(() => {
    const context = {
      showSchedule: this.ds.showSchedule(),
      confirmations: this.ds.timeConfirmations(),
      nameOf: (key: string) => this.ds.speaker(key)?.name,
    };
    const invitesLoaded = this.invites.hasValue();
    return this.ds.speakers().map((speaker) => {
      const sessions = this.ds.sessionsFor(speaker.$key, { unpublished: true });
      const checklist = speakerChecklist(speaker, sessions, context);
      const invite = this.inviteBySpeaker().get(speaker.$key);
      const many = sessions.length > 1;
      const speakerTodos = [
        ...checklist.profile.filter((item) => !item.done).map((item) => item.todo),
        ...checklist.sessions.flatMap((group) =>
          group.items
            .filter((item) => !item.done)
            .map((item) =>
              many ? `${item.todo} (${talkName(group.session, context.nameOf)})` : item.todo,
            ),
        ),
      ];
      const times = checklist.sessions.map((group) => ({
        session: group.session,
        state: group.confirmationDue ? group.confirmation : ('none' as const),
        label: !group.confirmationDue
          ? 'Not scheduled'
          : group.confirmation === 'confirmed'
            ? 'Confirmed'
            : group.confirmation === 'changed'
              ? 'Time changed'
              : 'Not confirmed',
      }));
      const needs = new Set(checklist.open.map(needOf).filter((need): need is Need => !!need));
      const haystack = [speaker.name, speaker.company, ...sessions.map((session) => session.title)]
        .filter(Boolean)
        .join('\n')
        .toLowerCase();
      return {
        speaker,
        sessions,
        checklist,
        speakerTodos,
        // Until the links load, don't claim a speaker has none.
        organizerTodos: organizerTodos(speaker, invite).filter(
          (todo) => invitesLoaded || !todo.includes('speaker link'),
        ),
        times,
        needs,
        invite,
        haystack,
      };
    });
  });

  readyCount = computed(() => this.rows().filter((row) => row.checklist.ready).length);

  needCounts = computed(() => {
    const counts = Object.fromEntries(NEEDS.map((need) => [need.value, 0])) as Record<Need, number>;
    for (const row of this.rows()) {
      for (const need of row.needs) counts[need]++;
    }
    return counts;
  });

  /** The rows the top count lets through; the filter pills split these. */
  private candidates = computed(() => {
    const need = this.needFilter();
    return need ? this.rows().filter((row) => row.needs.has(need)) : this.rows();
  });

  counts = computed<Record<Filter, number>>(() => {
    const rows = this.candidates();
    const ready = rows.filter((row) => row.checklist.ready).length;
    return {
      all: rows.length,
      'not-ready': rows.length - ready,
      ready,
      unpublished: rows.filter((row) => !row.speaker.published).length,
      published: rows.filter((row) => row.speaker.published).length,
    };
  });

  visible = computed(() => {
    const filter = this.filter();
    const terms = this.search().trim().toLowerCase().split(/\s+/).filter(Boolean);
    return this.candidates().filter(
      (row) =>
        (filter === 'all' ||
          (filter === 'ready' && row.checklist.ready) ||
          (filter === 'not-ready' && !row.checklist.ready) ||
          (filter === 'unpublished' && !row.speaker.published) ||
          (filter === 'published' && row.speaker.published)) &&
        terms.every((term) => row.haystack.includes(term)),
    );
  });

  toggleNeed(need: Need) {
    this.needFilter.update((current) => (current === need ? undefined : need));
  }

  initials = (name = '') =>
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();

  async copy(token: string, name: string) {
    this.copied.set(null);
    try {
      await navigator.clipboard.writeText(inviteLink(token));
      this.copied.set(token);
      this.linkStatus.set(`Copied the speaker link for ${name}.`);
    } catch {
      this.linkStatus.set('Could not copy the link. Open it and copy its address instead.');
    }
  }
}

/** A session's title once it's written, for telling a speaker's talks apart. */
function talkName(session: Session, nameOf: (key: string) => string | undefined) {
  return titleDone(session, nameOf) ? session.title : 'untitled talk';
}
