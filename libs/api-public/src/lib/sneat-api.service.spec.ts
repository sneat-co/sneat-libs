import {
  HttpClient,
  HttpHeaders,
  HttpParams,
  provideHttpClient,
  withXhr,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SneatUrlOperationBlocker } from '@sneat/core-public';
import { firstValueFrom } from 'rxjs';
import {
  IHttpRequestOptions,
  ISneatApiService,
} from './sneat-api-service.interface';
import {
  SneatApiAuthTokenBridge,
  SneatApiNotAuthenticatedError,
} from './sneat-api-auth-token.bridge';
import {
  DefaultSneatAppApiBaseUrl,
  SneatApiBaseUrl,
  SneatApiService,
} from './sneat-api.service';

describe('SneatApiService public transport', () => {
  let api: SneatApiService;
  let bridge: SneatApiAuthTokenBridge;
  let http: HttpTestingController;
  let operationBlockerMock: { isBlocked: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    operationBlockerMock = {
      isBlocked: vi.fn().mockReturnValue(false),
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: SneatApiBaseUrl, useValue: undefined },
        {
          provide: SneatUrlOperationBlocker,
          useValue: operationBlockerMock,
        },
      ],
    });
    api = TestBed.inject(SneatApiService);
    bridge = TestBed.inject(SneatApiAuthTokenBridge);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('fails protected calls closed when no auth adapter is registered', async () => {
    await expect(firstValueFrom(api.get('private'))).rejects.toBe(
      SneatApiNotAuthenticatedError,
    );
    http.expectNone(`${DefaultSneatAppApiBaseUrl}private`);
  });

  it('keeps protected and anonymous requests pending when server requests are blocked', () => {
    operationBlockerMock.isBlocked.mockImplementation(
      (operation) => operation === 'server-requests',
    );
    const events: string[] = [];

    api.get('private').subscribe({
      next: () => events.push('protected-next'),
      error: () => events.push('protected-error'),
      complete: () => events.push('protected-complete'),
    });
    api.getAsAnonymous('public').subscribe({
      next: () => events.push('anonymous-next'),
      error: () => events.push('anonymous-error'),
      complete: () => events.push('anonymous-complete'),
    });

    http.expectNone(`${DefaultSneatAppApiBaseUrl}private`);
    http.expectNone(`${DefaultSneatAppApiBaseUrl}public`);
    expect(events).toEqual([]);
  });

  it('defers a request while Firebase token readiness is pending', async () => {
    const auth = bridge.beginAuthentication();
    const response = firstValueFrom(api.get<{ ok: boolean }>('private'));
    http.expectNone(`${DefaultSneatAppApiBaseUrl}private`);

    auth.resolve('delayed-token');
    await Promise.resolve();
    const request = http.expectOne(`${DefaultSneatAppApiBaseUrl}private`);
    expect(request.request.headers.get('Authorization')).toBe(
      'Bearer delayed-token',
    );
    request.flush({ ok: true });
    await expect(response).resolves.toEqual({ ok: true });
  });

  it('fails pending calls closed once readiness resolves unauthenticated', async () => {
    const auth = bridge.beginAuthentication();
    const response = firstValueFrom(api.post('private', {}));
    auth.resolve();
    await expect(response).rejects.toBe(SneatApiNotAuthenticatedError);
  });

  it('preserves setApiAuthToken compatibility through the shared bridge', async () => {
    api.setApiAuthToken('explicit-token');
    const response = firstValueFrom(api.put<{ ok: boolean }>('private', {}));
    const request = http.expectOne(`${DefaultSneatAppApiBaseUrl}private`);
    expect(request.request.headers.get('Authorization')).toBe(
      'Bearer explicit-token',
    );
    request.flush({ ok: true });
    await expect(response).resolves.toEqual({ ok: true });

    api.setApiAuthToken(undefined);
    await expect(firstValueFrom(api.delete('private'))).rejects.toBe(
      SneatApiNotAuthenticatedError,
    );
  });

  describe('an explicit token set for an account', () => {
    const expectToken = async (token: string) => {
      const response = firstValueFrom(api.get('private'));
      const request = http.expectOne(`${DefaultSneatAppApiBaseUrl}private`);
      expect(request.request.headers.get('Authorization')).toBe(
        `Bearer ${token}`,
      );
      request.flush({});
      await response;
    };
    const expectNoToken = () =>
      expect(firstValueFrom(api.get('private'))).rejects.toBe(
        SneatApiNotAuthenticatedError,
      );

    it('is dropped for another account', async () => {
      api.setApiAuthToken('token-a', 'account-a');
      api.clearApiAuthTokenUnlessFor('account-b');
      await expectNoToken();
    });

    it('is dropped when no account is signed in', async () => {
      api.setApiAuthToken('token-a', 'account-a');
      api.clearApiAuthTokenUnlessFor(undefined);
      await expectNoToken();
    });

    it('is kept for its own account', async () => {
      api.setApiAuthToken('token-a', 'account-a');
      api.clearApiAuthTokenUnlessFor('account-a');
      await expectToken('token-a');
    });

    it('is never dropped when set without an account', async () => {
      api.setApiAuthToken('token-a');
      api.clearApiAuthTokenUnlessFor(undefined);
      await expectToken('token-a');
    });

    it("leaves an adapter's later state alone", async () => {
      api.setApiAuthToken('token-a', 'account-a');
      bridge.beginAuthentication().resolve('adapter-token');
      api.clearApiAuthTokenUnlessFor('account-b');
      await expectToken('adapter-token');
    });

    it("leaves an adapter's token resolver alone", async () => {
      api.setApiAuthToken('token-a', 'account-a');
      bridge
        .beginAuthentication()
        .resolveWithTokenResolver(async () => 'resolved-token');
      api.clearApiAuthTokenUnlessFor(undefined);
      const response = firstValueFrom(api.get('private'));
      await Promise.resolve();
      await Promise.resolve();
      const request = http.expectOne(`${DefaultSneatAppApiBaseUrl}private`);
      expect(request.request.headers.get('Authorization')).toBe(
        'Bearer resolved-token',
      );
      request.flush({});
      await response;
    });

    it("follows the next account's explicit token", async () => {
      api.setApiAuthToken('token-a', 'account-a');
      api.setApiAuthToken('token-b', 'account-b');
      api.clearApiAuthTokenUnlessFor('account-b');
      await expectToken('token-b');
      api.clearApiAuthTokenUnlessFor('account-a');
      await expectNoToken();
    });

    it('is not dropped twice: a cleared token stays unauthenticated', async () => {
      api.setApiAuthToken('token-a', 'account-a');
      api.clearApiAuthTokenUnlessFor(undefined);
      const auth = bridge.beginAuthentication();
      auth.resolve('adapter-token');
      api.clearApiAuthTokenUnlessFor(undefined);
      await expectToken('adapter-token');
    });
  });

  it('lets a newer auth readiness session supersede a stale resolution', async () => {
    const stale = bridge.beginAuthentication();
    const current = bridge.beginAuthentication();
    const response = firstValueFrom(api.get<{ ok: boolean }>('private'));
    stale.resolve('stale-token');
    http.expectNone(`${DefaultSneatAppApiBaseUrl}private`);
    current.resolve('current-token');
    await Promise.resolve();
    const request = http.expectOne(`${DefaultSneatAppApiBaseUrl}private`);
    expect(request.request.headers.get('Authorization')).toBe(
      'Bearer current-token',
    );
    request.flush({ ok: true });
    await response;
  });

  it('rejects a token that resolves after the auth session changes', async () => {
    let resolveToken!: (token: string) => void;
    const pendingToken = new Promise<string>(
      (resolve) => (resolveToken = resolve),
    );
    bridge.beginAuthentication().resolveWithTokenResolver(() => pendingToken);
    const response = firstValueFrom(api.get('private'));

    bridge.setExplicitToken(undefined);
    resolveToken('stale-token');

    await expect(response).rejects.toBe(SneatApiNotAuthenticatedError);
    http.expectNone(`${DefaultSneatAppApiBaseUrl}private`);
  });

  it('force-refreshes once and retries a protected request after a 401', async () => {
    const resolveToken = vi.fn((forceRefresh: boolean) =>
      Promise.resolve(forceRefresh ? 'refreshed-token' : 'expired-token'),
    );
    bridge.beginAuthentication().resolveWithTokenResolver(resolveToken);
    const response = firstValueFrom(api.get<{ ok: boolean }>('private'));
    await Promise.resolve();

    const expiredRequest = http.expectOne(
      `${DefaultSneatAppApiBaseUrl}private`,
    );
    expect(expiredRequest.request.headers.get('Authorization')).toBe(
      'Bearer expired-token',
    );
    expiredRequest.flush('expired', {
      status: 401,
      statusText: 'Unauthorized',
    });
    await Promise.resolve();

    const retriedRequest = http.expectOne(
      `${DefaultSneatAppApiBaseUrl}private`,
    );
    expect(retriedRequest.request.headers.get('Authorization')).toBe(
      'Bearer refreshed-token',
    );
    retriedRequest.flush({ ok: true });

    await expect(response).resolves.toEqual({ ok: true });
    expect(resolveToken.mock.calls).toEqual([[false], [true]]);
  });

  it('does not automatically retry a mutation after a 401', async () => {
    const resolveToken = vi.fn((forceRefresh: boolean) =>
      Promise.resolve(forceRefresh ? 'refreshed-token' : 'expired-token'),
    );
    bridge.beginAuthentication().resolveWithTokenResolver(resolveToken);
    const response = firstValueFrom(api.post('private', { value: 1 }));
    await Promise.resolve();

    const request = http.expectOne(`${DefaultSneatAppApiBaseUrl}private`);
    expect(request.request.headers.get('Authorization')).toBe(
      'Bearer expired-token',
    );
    request.flush('expired', {
      status: 401,
      statusText: 'Unauthorized',
    });

    await expect(response).rejects.toMatchObject({ status: 401 });
    expect(resolveToken.mock.calls).toEqual([[false]]);
  });

  it('force-refreshes once and retries an explicitly retry-safe POST after a 401', async () => {
    const resolveToken = vi.fn((forceRefresh: boolean) =>
      Promise.resolve(forceRefresh ? 'refreshed-token' : 'expired-token'),
    );
    bridge.beginAuthentication().resolveWithTokenResolver(resolveToken);
    const body = { spaceID: 'space-1' };
    const response = firstValueFrom(
      api.post<{ ok: boolean }>('status', body, {
        retryUnauthorizedOnce: true,
      }),
    );
    await Promise.resolve();

    const expiredRequest = http.expectOne(`${DefaultSneatAppApiBaseUrl}status`);
    expect(expiredRequest.request.body).toEqual(body);
    expect(expiredRequest.request.headers.get('Authorization')).toBe(
      'Bearer expired-token',
    );
    expiredRequest.flush('expired', {
      status: 401,
      statusText: 'Unauthorized',
    });
    await Promise.resolve();

    const retriedRequest = http.expectOne(`${DefaultSneatAppApiBaseUrl}status`);
    expect(retriedRequest.request.body).toEqual(body);
    expect(retriedRequest.request.headers.get('Authorization')).toBe(
      'Bearer refreshed-token',
    );
    retriedRequest.flush({ ok: true });

    await expect(response).resolves.toEqual({ ok: true });
    expect(resolveToken.mock.calls).toEqual([[false], [true]]);
  });

  it('keeps anonymous GET and POST independent of auth readiness', async () => {
    bridge.beginAuthentication();
    const getResult = firstValueFrom(
      api.getAsAnonymous<{ ok: boolean }>('public'),
    );
    const getRequest = http.expectOne(`${DefaultSneatAppApiBaseUrl}public`);
    expect(getRequest.request.headers.has('Authorization')).toBe(false);
    getRequest.flush({ ok: true });
    await getResult;

    const postResult = firstValueFrom(
      api.postAsAnonymous<{ ok: boolean }>('public', { value: 1 }),
    );
    const postRequest = http.expectOne(`${DefaultSneatAppApiBaseUrl}public`);
    expect(postRequest.request.body).toEqual({ value: 1 });
    expect(postRequest.request.headers.has('Authorization')).toBe(false);
    expect(postRequest.request.withCredentials).toBe(false);
    postRequest.flush({ ok: true });
    await postResult;
  });

  describe.each(['plain map', 'HttpHeaders'] as const)(
    'anonymous POST with %s',
    (headerType) => {
      const makeHeaders = (): IHttpRequestOptions['headers'] => {
        const values = {
          Authorization: 'ImproveIt-Visitor TEST_TOKEN',
          'X-Client': ['visitor-test', 'second-value'],
        };
        return headerType === 'HttpHeaders'
          ? new HttpHeaders(values)
          : Object.freeze(values);
      };

      it('forwards explicit options without reading or changing shared auth', async () => {
        const resolveToken = vi.fn<(forceRefresh: boolean) => Promise<string>>(
          () => Promise.resolve('signed-in-token'),
        );
        bridge.beginAuthentication().resolveWithTokenResolver(resolveToken);
        const resolveBridge = vi.spyOn(bridge, 'resolvedToken');
        const setToken = vi.spyOn(bridge, 'setExplicitToken');
        const beginAuth = vi.spyOn(bridge, 'beginAuthentication');
        const headers = makeHeaders();
        const options = Object.freeze({
          headers,
          params: new HttpParams().set('version', '1'),
          reportProgress: true,
          withCredentials: true,
        });
        const body = Object.freeze({ text: 'synthetic feedback' });
        const publicApi: ISneatApiService = api;
        const response = firstValueFrom(
          publicApi.postAsAnonymous<{ ok: boolean }>(
            'improveit/save_draft',
            body,
            options,
          ),
        );
        const request = http.expectOne(
          `${DefaultSneatAppApiBaseUrl}improveit/save_draft?version=1`,
        );
        expect(request.request.method).toBe('POST');
        expect(request.request.body).toBe(body);
        expect(request.request.headers.get('Authorization')).toBe(
          'ImproveIt-Visitor TEST_TOKEN',
        );
        expect(request.request.headers.getAll('X-Client')).toEqual([
          'visitor-test',
          'second-value',
        ]);
        expect(request.request.withCredentials).toBe(true);
        expect(request.request.reportProgress).toBe(true);
        request.flush({ ok: true });
        await expect(response).resolves.toEqual({ ok: true });
        expect(resolveBridge).not.toHaveBeenCalled();
        expect(resolveToken).not.toHaveBeenCalled();
        expect(setToken).not.toHaveBeenCalled();
        expect(beginAuth).not.toHaveBeenCalled();

        // A subsequent protected POST still uses the actual signed-in identity.
        const protectedResponse = firstValueFrom(
          api.post('private', {}, { headers }),
        );
        await Promise.resolve();
        const protectedRequest = http.expectOne(
          `${DefaultSneatAppApiBaseUrl}private`,
        );
        expect(protectedRequest.request.headers.get('Authorization')).toBe(
          'Bearer signed-in-token',
        );
        expect(protectedRequest.request.headers.getAll('X-Client')).toEqual([
          'visitor-test',
          'second-value',
        ]);
        protectedRequest.flush({ ok: true });
        await protectedResponse;
        const originalHeaders =
          headers instanceof HttpHeaders ? headers : new HttpHeaders(headers);
        expect(originalHeaders.get('Authorization')).toBe(
          'ImproveIt-Visitor TEST_TOKEN',
        );
        expect(options.headers).toBe(headers);
        expect(options.params.toString()).toBe('version=1');
        expect(resolveToken).toHaveBeenCalledExactlyOnceWith(false);
        expect(setToken).not.toHaveBeenCalled();
        expect(beginAuth).not.toHaveBeenCalled();
      });

      it('returns a 401 once without auth resolution, mutation or retry', async () => {
        bridge.beginAuthentication();
        const resolveBridge = vi.spyOn(bridge, 'resolvedToken');
        const setToken = vi.spyOn(bridge, 'setExplicitToken');
        const beginAuth = vi.spyOn(bridge, 'beginAuthentication');
        const response = firstValueFrom(
          api.postAsAnonymous(
            'improveit/save_draft',
            {},
            { headers: makeHeaders() },
          ),
        );
        const request = http.expectOne(
          `${DefaultSneatAppApiBaseUrl}improveit/save_draft`,
        );
        expect(request.request.withCredentials).toBe(false);
        request.flush('expired', { status: 401, statusText: 'Unauthorized' });
        await expect(response).rejects.toMatchObject({ status: 401 });
        http.expectNone(`${DefaultSneatAppApiBaseUrl}improveit/save_draft`);
        expect(resolveBridge).not.toHaveBeenCalled();
        expect(setToken).not.toHaveBeenCalled();
        expect(beginAuth).not.toHaveBeenCalled();
      });
    },
  );

  it('keeps anonymous POST pending without HTTP or auth activity when blocked', () => {
    operationBlockerMock.isBlocked.mockReturnValue(true);
    const resolveBridge = vi.spyOn(bridge, 'resolvedToken');
    const setToken = vi.spyOn(bridge, 'setExplicitToken');
    const beginAuth = vi.spyOn(bridge, 'beginAuthentication');
    const events = vi.fn();
    const options = Object.freeze({
      headers: Object.freeze({ Authorization: 'ImproveIt-Visitor TEST_TOKEN' }),
    });
    for (const requestOptions of [undefined, options]) {
      const subscription = api
        .postAsAnonymous('improveit/save_draft', {}, requestOptions)
        .subscribe({
          next: events,
          error: events,
          complete: events,
        });
      expect(subscription.closed).toBe(false);
      subscription.unsubscribe();
    }
    http.expectNone(() => true);
    expect(events).not.toHaveBeenCalled();
    expect(resolveBridge).not.toHaveBeenCalled();
    expect(setToken).not.toHaveBeenCalled();
    expect(beginAuth).not.toHaveBeenCalled();
  });

  it('uses the configured base URL for anonymous POST', async () => {
    const customApi = new SneatApiService(
      TestBed.inject(HttpClient),
      bridge,
      'https://custom-api.example/v0/',
      operationBlockerMock as unknown as SneatUrlOperationBlocker,
    );
    const response = firstValueFrom(
      customApi.postAsAnonymous(
        'improveit/save_draft',
        {},
        {
          headers: { Authorization: 'ImproveIt-Visitor TEST_TOKEN' },
        },
      ),
    );
    const request = http.expectOne(
      'https://custom-api.example/v0/improveit/save_draft',
    );
    request.flush({ ok: true });
    await expect(response).resolves.toEqual({ ok: true });
  });

  it('sends password reset requests to the backend without an auth token', async () => {
    bridge.beginAuthentication();
    const payload = {
      email: 'person@example.test',
      returnUrl: 'https://app.example.test/account',
    };

    const result = firstValueFrom(
      api.postAsAnonymous<{ ok: boolean }>(
        'auth/request-password-reset',
        payload,
      ),
    );

    const request = http.expectOne(
      'https://api.sneat.cloud/v0/auth/request-password-reset',
    );
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(payload);
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({ ok: true });
    await expect(result).resolves.toEqual({ ok: true });
  });

  it('preserves custom base URLs, params, and request options', async () => {
    const customApi = new SneatApiService(
      TestBed.inject(HttpClient),
      bridge,
      'https://custom-api.example/',
      operationBlockerMock as unknown as SneatUrlOperationBlocker,
    );
    customApi.setApiAuthToken('custom-token');
    const params = new HttpParams().set('id', '123');
    const response = firstValueFrom(
      customApi.get<{ ok: boolean }>('search', params, {
        headers: new HttpHeaders({ 'X-Client': 'compatibility-test' }),
        withCredentials: true,
      }),
    );
    const request = http.expectOne(
      (candidate) =>
        candidate.url === 'https://custom-api.example/search' &&
        candidate.params.get('id') === '123',
    );
    expect(request.request.headers.get('Authorization')).toBe(
      'Bearer custom-token',
    );
    expect(request.request.headers.get('X-Client')).toBe('compatibility-test');
    expect(request.request.withCredentials).toBe(true);
    request.flush({ ok: true });
    await expect(response).resolves.toEqual({ ok: true });
  });

  it('preserves anonymous params and DELETE bodies', async () => {
    const anonymous = firstValueFrom(
      api.getAsAnonymous<{ ok: boolean }>(
        'search',
        new HttpParams().set('q', 'test'),
      ),
    );
    const anonymousRequest = http.expectOne(
      (candidate) => candidate.params.get('q') === 'test',
    );
    anonymousRequest.flush({ ok: true });
    await anonymous;

    api.setApiAuthToken('delete-token');
    const deleted = firstValueFrom(
      api.delete<{ ok: boolean }>('spaces', undefined, { id: 'space-1' }),
    );
    const deleteRequest = http.expectOne(`${DefaultSneatAppApiBaseUrl}spaces`);
    expect(deleteRequest.request.method).toBe('DELETE');
    expect(deleteRequest.request.body).toEqual({ id: 'space-1' });
    deleteRequest.flush({ ok: true });
    await deleted;
  });

  it('retains the legacy destroy hook', () => {
    expect(api.ngOnDestroy()).toBeUndefined();
  });
});
