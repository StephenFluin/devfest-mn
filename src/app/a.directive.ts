import { Directive, ElementRef, inject, AfterViewInit } from '@angular/core';

/** Whether an anchor points to a different origin over HTTP(S), so it should open in a new tab. */
export function isExternalHttpLink(
  link: Pick<HTMLAnchorElement, 'protocol' | 'hostname'>,
  currentHostname: string,
): boolean {
  const isHttp = link.protocol === 'http:' || link.protocol === 'https:';
  return isHttp && !!link.hostname && link.hostname !== currentHostname;
}

@Directive({
  // Applies to every link on purpose.
  // eslint-disable-next-line @angular-eslint/directive-selector
  selector: 'a',
  standalone: true,
})
export class ADirective implements AfterViewInit {
  ref = inject<ElementRef<HTMLAnchorElement>>(ElementRef);

  ngAfterViewInit() {
    if (typeof window === 'undefined') return;

    const link = this.ref.nativeElement;
    if (!isExternalHttpLink(link, window.location.hostname)) {
      return;
    }

    link.relList.add('noopener');
    link.target = '_blank';
  }
}
