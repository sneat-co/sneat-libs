import { Injectable } from '@angular/core';
import {
  BehaviorSubject,
  Observable,
  defer,
  filter,
  map,
  of,
  switchMap,
  take,
} from 'rxjs';

export const SneatApiNotAuthenticatedError =
  'User is not authenticated yet - no Firebase ID token';

type AuthTokenState =
  | { readonly status: 'unavailable' | 'pending' | 'unauthenticated' }
  | { readonly status: 'authenticated'; readonly token: string }
  | {
      readonly status: 'authenticated';
      readonly resolveToken: SneatApiAuthTokenResolver;
    };

export type SneatApiAuthTokenResolver = (
  forceRefresh: boolean,
) => Promise<string | undefined>;

export interface ISneatApiAuthResolution {
  resolve(token?: string): void;
}

export interface ISneatApiAuthTokenResolution
  extends ISneatApiAuthResolution {
  resolveWithTokenResolver(resolver: SneatApiAuthTokenResolver): void;
}

/** Root-scoped, Firebase-free bridge shared by API clients created before a
 * lazy authenticated route. The adapter marks it pending synchronously, then
 * resolves token/unauthenticated when Firebase readiness completes. */
@Injectable({ providedIn: 'root' })
export class SneatApiAuthTokenBridge {
  private generation = 0;
  private readonly state = new BehaviorSubject<AuthTokenState>({
    status: 'unavailable',
  });

  beginAuthentication(): ISneatApiAuthTokenResolution {
    const generation = ++this.generation;
    this.state.next({ status: 'pending' });
    const resolveWithTokenResolver = (
      resolveToken: SneatApiAuthTokenResolver,
    ): void => {
      if (generation !== this.generation) return;
      this.state.next({ status: 'authenticated', resolveToken });
    };
    return {
      resolve: (token?: string) => {
        if (generation !== this.generation) return;
        this.state.next(
          token
            ? { status: 'authenticated', token }
            : { status: 'unauthenticated' },
        );
      },
      resolveWithTokenResolver,
    };
  }

  /**
   * The account an explicit token was set for, while that token is still the
   * bridge's state (the same generation); see clearExplicitTokenUnlessFor.
   */
  private explicitTokenOwner?: { uid: string; generation: number };

  /**
   * Sets the token API requests carry until an adapter or another explicit
   * token replaces it. Give the account's uid to have
   * clearExplicitTokenUnlessFor drop the token once that account is gone.
   */
  setExplicitToken(token?: string, uid?: string): void {
    const generation = ++this.generation;
    this.explicitTokenOwner = token && uid ? { uid, generation } : undefined;
    this.state.next(
      token
        ? { status: 'authenticated', token }
        : { status: 'unauthenticated' },
    );
  }

  /**
   * Drops an explicit token set for another account than uid (or for any
   * account, when uid is undefined), so the next account's requests never
   * carry it. Leaves alone a token set without a uid and any state an adapter
   * or a later explicit token has since replaced it with.
   */
  clearExplicitTokenUnlessFor(uid?: string): void {
    const owner = this.explicitTokenOwner;
    if (!owner || owner.generation !== this.generation || owner.uid === uid)
      return;
    this.setExplicitToken(undefined);
  }

  resolvedToken(forceRefresh = false): Observable<string> {
    return this.state.pipe(
      filter((state) => state.status !== 'pending'),
      take(1),
      switchMap((state) => {
        if (state.status !== 'authenticated') {
          throw SneatApiNotAuthenticatedError;
        }
        if ('token' in state) return of(state.token);
        return defer(() => state.resolveToken(forceRefresh)).pipe(
          map((token) => {
            if (this.state.value !== state || !token) {
              throw SneatApiNotAuthenticatedError;
            }
            return token;
          }),
        );
      }),
    );
  }
}
