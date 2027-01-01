import { Component, computed, input } from '@angular/core';
import { DatePipe } from '@angular/common';

import {
  coSpeakersOf,
  formatLabel,
  isLinkedIn,
  ProposalRow,
  splitLinks,
} from '../shared/proposals';

/** Everything a submitter wrote: the session, then who'd give it. */
@Component({
  selector: 'app-proposal-details',
  template: `
    @let proposal = row().proposal;
    @let submitter = row().submitter;
    <p class="muted">
      {{ formatLabel(proposal.format) }} · Submitted {{ proposal.submittedAt | date: 'MMM d' }}
      @if ((proposal.updatedAt ?? 0) > (proposal.submittedAt ?? 0)) {
        · Edited {{ proposal.updatedAt | date: 'MMM d' }}
      }
    </p>
    <p class="text">{{ proposal.abstract }}</p>
    @if (proposal.notes) {
      <h4>Notes for the organizers</h4>
      <p class="text">{{ proposal.notes }}</p>
    }
    <h4>{{ submitter.name }}{{ submitter.company ? ', ' + submitter.company : '' }}</h4>
    <p class="muted">{{ submitter.location }}</p>
    <p class="text">{{ submitter.bio }}</p>
    <p class="links">
      <a [href]="'mailto:' + submitter.email">{{ submitter.email }}</a>
      @if (submitter.website) {
        <a [href]="submitter.website" target="_blank" rel="noopener nofollow">Website</a>
      }
      @if (submitter.linkedin) {
        <a [href]="submitter.linkedin" target="_blank" rel="noopener nofollow">{{
          isLinkedIn(submitter.linkedin) ? 'LinkedIn' : 'Profile'
        }}</a>
      }
    </p>
    @if (submitter.work) {
      <h4>Speaking and other relevant work</h4>
      <p class="text">
        @for (part of work(); track $index) {
          @if (part.link) {
            <a [href]="part.text" target="_blank" rel="noopener nofollow">{{ part.text }}</a>
          } @else {
            <ng-container>{{ part.text }}</ng-container>
          }
        }
      </p>
    }
    @for (person of coSpeakers(); track person.email) {
      <h4>{{ person.name }} (co-speaker)</h4>
      @if (person.bio) {
        <p class="text">{{ person.bio }}</p>
      }
      <p class="links">
        <a [href]="'mailto:' + person.email">{{ person.email }}</a>
      </p>
    }
  `,
  styles: `
    .text {
      max-width: 75ch;
      overflow-wrap: anywhere;
      white-space: pre-line;
    }
    h4 {
      margin: 16px 0 4px;
      font: var(--mat-sys-title-small);
    }
    .links {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 16px;
    }
  `,
  imports: [DatePipe],
})
export class ProposalDetailsComponent {
  row = input.required<ProposalRow>();
  readonly formatLabel = formatLabel;
  readonly isLinkedIn = isLinkedIn;
  work = computed(() => splitLinks(this.row().submitter.work));
  coSpeakers = computed(() => coSpeakersOf(this.row().proposal));
}
