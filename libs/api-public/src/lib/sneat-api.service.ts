import {
  HttpClient,
  HttpErrorResponse,
  HttpHeaders,
  HttpParams,
} from '@angular/common/http';
import {
  Inject,
  Injectable,
  InjectionToken,
  OnDestroy,
  Optional,
} from '@angular/core';
import { SneatUrlOperationBlocker } from '@sneat/core-public';
import { NEVER, Observable, catchError, switchMap, throwError } from 'rxjs';
import { SneatApiAuthTokenBridge } from './sneat-api-auth-token.bridge';
import {
  IHttpRequestOptions,
  ISneatApiPostOptions,
  ISneatApiService,
} from './sneat-api-service.interface';

/** @deprecated Use SneatApiAuthTokenBridge. Retained as a source-compatible
 * token for consumers of the original @sneat/api surface. */
export const SneatApiAuthTokenProvider = new InjectionToken(
  'SneatApiAuthTokenProvider',
);
export const SneatApiBaseUrl = new InjectionToken<string>('SneatApiBaseUrl');
export const DefaultSneatAppApiBaseUrl = 'https://api.sneat.cloud/v0/';

@Injectable({ providedIn: 'root' })
export class SneatApiService implements ISneatApiService, OnDestroy {
  private readonly baseUrl: string;

  constructor(
    private readonly httpClient: HttpClient,
    private readonly authTokenBridge: SneatApiAuthTokenBridge,
    @Inject(SneatApiBaseUrl) @Optional() baseUrl: string | null,
    private readonly operationBlocker: SneatUrlOperationBlocker,
  ) {
    this.baseUrl = baseUrl ?? DefaultSneatAppApiBaseUrl;
  }

  /** See SneatApiAuthTokenBridge.setExplicitToken. */
  setApiAuthToken = (token?: string, uid?: string): void =>
    this.authTokenBridge.setExplicitToken(token, uid);

  /** See SneatApiAuthTokenBridge.clearExplicitTokenUnlessFor. */
  clearApiAuthTokenUnlessFor = (uid?: string): void =>
    this.authTokenBridge.clearExplicitTokenUnlessFor(uid);

  post<T>(
    endpoint: string,
    body: unknown,
    options?: ISneatApiPostOptions,
  ): Observable<T> {
    const { retryUnauthorizedOnce = false, ...httpOptions } = options ?? {};
    return this.withAuth(
      (headers) =>
        this.httpClient.post<T>(this.baseUrl + endpoint, body, {
          ...httpOptions,
          headers: this.withAuthorization(httpOptions.headers, headers),
        }),
      retryUnauthorizedOnce,
    );
  }

  put<T>(
    endpoint: string,
    body: unknown,
    options?: IHttpRequestOptions,
  ): Observable<T> {
    return this.withAuth((headers) =>
      this.httpClient.put<T>(this.baseUrl + endpoint, body, {
        ...options,
        headers: this.withAuthorization(options?.headers, headers),
      }),
    );
  }

  get<T>(
    endpoint: string,
    params?: HttpParams,
    options?: IHttpRequestOptions,
  ): Observable<T> {
    return this.withAuth(
      (headers) =>
        this.httpClient.get<T>(this.baseUrl + endpoint, {
          ...options,
          headers: this.withAuthorization(options?.headers, headers),
          params: params ?? options?.params,
        }),
      true,
    );
  }

  getAsAnonymous<T>(
    endpoint: string,
    params?: HttpParams,
    options?: IHttpRequestOptions,
  ): Observable<T> {
    if (this.operationBlocker.isBlocked('server-requests')) {
      return NEVER;
    }
    return this.httpClient.get<T>(this.baseUrl + endpoint, {
      ...options,
      params: params ?? options?.params,
    });
  }

  postAsAnonymous<T>(
    endpoint: string,
    body: unknown,
    options?: IHttpRequestOptions,
  ): Observable<T> {
    if (this.operationBlocker.isBlocked('server-requests')) {
      return NEVER;
    }
    return this.httpClient.post<T>(this.baseUrl + endpoint, body, options);
  }

  delete<T>(
    endpoint: string,
    params?: HttpParams,
    body?: unknown,
  ): Observable<T> {
    return this.withAuth((headers) =>
      this.httpClient.delete<T>(this.baseUrl + endpoint, {
        params,
        headers,
        body,
      }),
    );
  }

  ngOnDestroy(): void {
    // The Firebase listener now belongs to the lazy auth adapter. Keep this
    // lifecycle method for source compatibility with the original API client.
  }

  private withAuth<T>(
    request: (headers: HttpHeaders) => Observable<T>,
    retryUnauthorized = false,
  ): Observable<T> {
    if (this.operationBlocker.isBlocked('server-requests')) {
      return NEVER;
    }
    return this.authTokenBridge.resolvedToken(false).pipe(
      switchMap((token) => {
        const authenticatedRequest = request(
          new HttpHeaders({ Authorization: `Bearer ${token}` }),
        );
        return authenticatedRequest.pipe(
          catchError((error: unknown) => {
            if (
              !retryUnauthorized ||
              !(error instanceof HttpErrorResponse) ||
              error.status !== 401
            ) {
              return throwError(() => error);
            }
            return this.authTokenBridge.resolvedToken(true).pipe(
              switchMap((refreshedToken) =>
                request(
                  new HttpHeaders({
                    Authorization: `Bearer ${refreshedToken}`,
                  }),
                ),
              ),
            );
          }),
        );
      }),
    );
  }

  private withAuthorization(
    configuredHeaders: IHttpRequestOptions['headers'],
    authorization: HttpHeaders,
  ): HttpHeaders {
    const result =
      configuredHeaders instanceof HttpHeaders
        ? configuredHeaders
        : new HttpHeaders(configuredHeaders);
    return result.set(
      'Authorization',
      authorization.get('Authorization') ?? '',
    );
  }
}
