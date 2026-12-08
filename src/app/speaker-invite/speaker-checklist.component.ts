import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, DOCUMENT, inject, input } from '@angular/core';

import { ChecklistItem, SessionChecklist, SpeakerChecklist, titleDone } from './speaker-checklist';
import { DataService } from '../shared/data.service';

type ItemState = 'done' | 'unsaved' | 'changed' | 'todo' | 'later';

/**
 * The speaker checklist card at the top of a speaker's page: how far along they are, and a row per
 * item that takes them to its field. With `readonly`, for organizers, the rows don't link anywhere.
 */
@Component({
  selector: 'app-speaker-checklist',
  template: `
    @let list = checklist();
    <section class="checklist" [class.ready]="list.ready" aria-labelledby="checklist-heading">
      <div class="summary">
        <h2 id="checklist-heading">
          {{ list.ready ? "You're all set" : readonly() ? 'Checklist' : 'Your checklist' }}
        </h2>
        <p class="progress-text">
          @if (list.ready) {
            {{
              readonly()
                ? 'Everything required is in.'
                : 'Thanks! Everything we need is in. Come back any time to make changes.'
            }}
          } @else {
            <strong>{{ list.done }} of {{ list.total }}</strong> done
          }
        </p>
        <div
          class="bar"
          role="progressbar"
          aria-labelledby="checklist-heading"
          [attr.aria-valuemax]="list.total"
          aria-valuemin="0"
          [attr.aria-valuenow]="list.done"
          [attr.aria-valuetext]="list.done + ' of ' + list.total + ' done'"
        >
          <span [style.width.%]="list.total ? (list.done / list.total) * 100 : 100"></span>
        </div>
      </div>

      <h3>{{ readonly() ? 'Profile' : 'Your profile' }}</h3>
      <ul>
        @for (item of list.profile; track item.id) {
          <ng-container *ngTemplateOutlet="row; context: { $implicit: item }" />
        }
      </ul>

      @for (group of list.sessions; track group.session.$key; let i = $index) {
        <h3>{{ talkName(group, i) }}</h3>
        <ul>
          @for (item of group.items; track item.id) {
            <ng-container *ngTemplateOutlet="row; context: { $implicit: item }" />
          }
        </ul>
      }

      @if (later().length) {
        <h3 class="later-heading">Around your talk</h3>
        <p class="later-note">Not needed yet. Add it any time up to a day after your talk.</p>
        <ul>
          @for (entry of later(); track entry.item.id) {
            <ng-container
              *ngTemplateOutlet="row; context: { $implicit: entry.item, suffix: entry.suffix }"
            />
          }
        </ul>
      }
    </section>

    <ng-template #row let-item let-suffix="suffix">
      @let state = stateOf(item);
      <li>
        @if (readonly()) {
          <div class="item" [class]="state">
            <ng-container *ngTemplateOutlet="inside; context: { item, state, suffix }" />
          </div>
        } @else {
          <button type="button" class="item" [class]="state" (click)="go(item.id)">
            <ng-container *ngTemplateOutlet="inside; context: { item, state, suffix }" />
          </button>
        }
      </li>
    </ng-template>

    <ng-template #inside let-item="item" let-state="state" let-suffix="suffix">
      <span class="mark" aria-hidden="true">
        @switch (state) {
          @case ('done') {
            <svg viewBox="0 0 20 20"><path d="M5 10.5l3.2 3.2L15 7" /></svg>
          }
          @case ('changed') {
            <svg viewBox="0 0 20 20"><path d="M10 5.5v5.5M10 14.2v.3" /></svg>
          }
          @case ('unsaved') {
            <svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="3" /></svg>
          }
        }
      </span>
      <span class="text">
        <span class="label">{{ item.label }}{{ suffix ? ' · ' + suffix : '' }}</span>
        @if (state !== 'done' && hintOf(item); as hint) {
          <span class="hint">{{ hint }}</span>
        }
      </span>
      <span class="state">{{ stateLabel[state] }}</span>
    </ng-template>
  `,
  styles: `
    :host {
      --done: #188038;
      --warn: #b06000;
      --pending: #0066cc;
      display: block;
    }
    @media (prefers-color-scheme: dark) {
      :host {
        --done: #81c995;
        --warn: #fdd663;
        --pending: #6cb4ff;
      }
    }
    .checklist {
      text-align: left;
      padding: 20px;
      border: 1px solid var(--color-border-soft);
      border-radius: 12px;
      background: var(--color-surface);
    }
    .summary {
      margin-bottom: 8px;
    }
    h2 {
      margin: 0 0 4px;
      font-size: 22px;
      letter-spacing: 0.5px;
      text-transform: none;
      color: var(--color-text);
    }
    .ready h2 {
      color: var(--done);
    }
    .progress-text {
      margin: 0 0 12px;
    }
    .bar {
      height: 8px;
      border-radius: 999px;
      background: var(--color-surface-strong);
      overflow: hidden;
    }
    .bar span {
      display: block;
      height: 100%;
      border-radius: inherit;
      background: var(--done);
      transition: width 300ms ease;
    }
    @media (prefers-reduced-motion: reduce) {
      .bar span {
        transition: none;
      }
    }
    h3 {
      margin: 20px 0 6px;
      font-size: 13px;
      font-weight: bold;
      letter-spacing: 0.8px;
      text-transform: uppercase;
      color: var(--color-text-muted);
    }
    .later-note {
      margin: -2px 0 6px;
      font-size: 14px;
      color: var(--color-text-muted);
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li + li {
      border-top: 1px solid var(--color-border);
    }
    .item {
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      min-height: 48px;
      margin: 0;
      padding: 8px 4px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--color-text);
      font: inherit;
      font-weight: normal;
      text-align: left;
    }
    button.item {
      cursor: pointer;
    }
    button.item:hover {
      background: var(--color-surface-strong);
    }
    button.item:focus-visible {
      outline: 2px solid var(--pending);
      outline-offset: 2px;
    }
    .mark {
      flex: none;
      display: grid;
      place-items: center;
      width: 24px;
      height: 24px;
      border: 2px solid var(--color-text-muted);
      border-radius: 50%;
    }
    .mark svg {
      width: 20px;
      height: 20px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2.4;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .done .mark {
      border-color: var(--done);
      background: var(--done);
      color: var(--color-bg);
    }
    .changed .mark {
      border-color: var(--warn);
      color: var(--warn);
    }
    .unsaved .mark {
      border-color: var(--pending);
      color: var(--pending);
    }
    .unsaved .mark circle {
      fill: currentColor;
      stroke: none;
    }
    .later .mark {
      border-style: dashed;
    }
    .text {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .done .label {
      color: var(--color-text-muted);
    }
    .hint {
      font-size: 13px;
      color: var(--color-text-muted);
    }
    .changed .hint {
      color: var(--warn);
    }
    .state {
      flex: none;
      font-size: 13px;
      font-weight: bold;
      color: var(--color-text-muted);
    }
    .todo .state {
      color: var(--pending);
    }
    .unsaved .state {
      color: var(--pending);
    }
    .changed .state {
      color: var(--warn);
    }
    .done .state {
      color: var(--done);
    }
  `,
  imports: [NgTemplateOutlet],
})
export class SpeakerChecklistComponent {
  private document = inject(DOCUMENT);
  private ds = inject(DataService);

  readonly checklist = input.required<SpeakerChecklist>();
  /** Ids of items with changes typed into their form but not saved. */
  readonly unsaved = input<string[]>([]);
  /** For organizers: rows show state but don't link to fields. */
  readonly readonly = input(false);
  /** Ids of items the speaker can no longer change, because their talk is over. */
  readonly locked = input<string[]>([]);

  readonly stateLabel: Record<ItemState, string> = {
    done: 'Done',
    unsaved: 'Not saved yet',
    changed: 'Confirm again',
    todo: 'To do',
    later: 'Later',
  };

  /** Later items from every session, named by session when there's more than one. */
  later = computed(() => {
    const sessions = this.checklist().sessions;
    return sessions.flatMap((group, i) =>
      group.later.map((item) => ({
        item,
        suffix: sessions.length > 1 ? this.talkName(group, i) : undefined,
      })),
    );
  });

  hintOf(item: ChecklistItem) {
    if (this.locked().includes(item.id)) {
      return 'Locked now that your talk is over. Email info@devfest.mn to change it.';
    }
    return item.hint;
  }

  stateOf(item: ChecklistItem): ItemState {
    if (this.unsaved().includes(item.id)) return 'unsaved';
    if (item.done) return 'done';
    if (item.hint && item.id.startsWith('time-')) return 'changed';
    return item.kind === 'later' ? 'later' : 'todo';
  }

  /** The session's title once it's written, or "Your talk". */
  talkName(group: SessionChecklist, index: number) {
    const count = this.checklist().sessions.length;
    if (titleDone(group.session, (key) => this.ds.speaker(key)?.name)) return group.session.title;
    return count > 1 ? `Talk ${index + 1}` : 'Your talk';
  }

  /** Scrolls to the item's field and puts the cursor in it. */
  go(id: string) {
    const target = this.document.getElementById(`field-${id}`) as HTMLElement | null;
    if (!target) return;
    const reduce = this.document.defaultView?.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    if (!target.matches(':disabled')) target.focus({ preventScroll: true });
  }
}
