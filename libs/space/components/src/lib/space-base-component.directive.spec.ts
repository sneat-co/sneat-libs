import { Component, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { NavController } from '@ionic/angular';
import { SneatUserService } from '@sneat/auth-core';
import {
  ErrorLogger,
  ISpaceRef,
  readCurrentSpace,
  writeCurrentSpace,
} from '@sneat/core';
import { ISpaceContext } from '@sneat/space-models';
import { SpaceService } from '@sneat/space-services';
import { ClassName } from '@sneat/ui';
import { BehaviorSubject, NEVER, Subject } from 'rxjs';
import { SpaceBaseComponent } from './space-base-component.directive';
import { SpaceComponentBaseParams } from './space-component-base-params.service';
import { SpaceModuleBaseComponent } from './space-module-base.component';

// Regression tests for sneat-co/sneat-libs#226: spaceIDChanged$ replays the
// current space ID (shareReplay(1)), so a watch guarded by
// takeUntil(spaceIDChanged$) ended before its first value once anything had
// subscribed to spaceIDChanged$. Each test subscribes to spaceIDChanged$
// first, as e.g. a page's context service does, and then checks that the
// per-space watch stays open until the space really changes.

const watches = new Map<string, Subject<ISpaceContext>>();
const spaceWatch = (id: string) => {
  let w = watches.get(id);
  if (!w) {
    w = new Subject<ISpaceContext>();
    watches.set(id, w);
  }
  return w;
};

@Component({ selector: 'sneat-test-space', template: '' })
class TestSpaceComponent extends SpaceBaseComponent {
  readonly received: string[] = [];
  readonly items: Record<string, Subject<string>> = {};

  constructor() {
    super();
    // An early subscriber, so later subscribers get the replayed ID.
    this.spaceIDChanged$.subscribe();
  }

  setSpace(ref: ISpaceRef): void {
    this.$spaceRef.set(ref);
  }

  get spaceDbo() {
    return this.$space().dbo;
  }

  protected override onSpaceIdChanged(): void {
    const id = this.$spaceID();
    if (!id) {
      return;
    }
    // A per-space watch, ended by the documented helper.
    const items = new Subject<string>();
    this.items[id] = items;
    items
      .pipe(this.takeUntilSpaceIdChanged())
      .subscribe((v) => this.received.push(`${id}:${v}`));
  }
}

class TestModuleService {
  readonly records: Record<string, Subject<{ dbo?: { title: string } }>> = {};
  watchSpaceModuleRecord(id: string) {
    const r = new Subject<{ dbo?: { title: string } }>();
    this.records[id] = r;
    return r;
  }
}

@Component({ selector: 'sneat-test-space-module', template: '' })
class TestSpaceModuleComponent extends SpaceModuleBaseComponent<
  { title: string },
  { title: string }
> {
  readonly dbos: (string | null)[] = [];

  constructor() {
    super(new TestModuleService() as never);
    this.spaceIDChanged$.subscribe();
  }

  get moduleService() {
    return this.spaceModuleService as unknown as TestModuleService;
  }

  setSpace(ref: ISpaceRef): void {
    this.$spaceRef.set(ref);
  }

  protected override onSpaceModuleDboChanged(dbo: { title: string } | null) {
    this.dbos.push(dbo?.title ?? null);
  }
}

describe('SpaceBaseComponent per-space watches (sneat-libs#226)', () => {
  beforeEach(() => {
    // The space record watch starts in a 1 ms timeout; keep it inside the test.
    vi.useFakeTimers();
    watches.clear();
    TestBed.configureTestingModule({
      providers: [
        { provide: ClassName, useValue: 'TestSpaceComponent' },
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: ErrorLogger,
          useValue: { logError: vi.fn(), logErrorHandler: () => vi.fn() },
        },
        { provide: NavController, useValue: {} },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: new BehaviorSubject(convertToParamMap({})) },
        },
        {
          provide: SpaceService,
          useValue: { watchSpace: vi.fn((id: string) => spaceWatch(id)) },
        },
        {
          provide: SpaceComponentBaseParams,
          useValue: {
            userService: {
              userChanged: NEVER,
              currentUserID: 'u1',
            } as unknown as SneatUserService,
            loggerFactory: { getLogger: () => console },
            spaceNavService: {},
          },
        },
      ],
    });
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it('keeps a takeUntilSpaceIdChanged() watch open until the space changes', () => {
    const f = TestBed.createComponent(TestSpaceComponent);
    const c = f.componentInstance;
    f.detectChanges(); // ngOnInit first: it reads the (empty) route params
    c.setSpace({ id: 's1', type: 'company' });
    f.detectChanges();
    c.items['s1'].next('a');
    expect(c.received).toEqual(['s1:a']);

    c.setSpace({ id: 's2', type: 'company' });
    f.detectChanges();
    c.items['s1'].next('late'); // ended by the switch
    c.items['s2'].next('b');
    expect(c.received).toEqual(['s1:a', 's2:b']);
  });

  it("keeps the space record watch open and applies the space's dbo", () => {
    const f = TestBed.createComponent(TestSpaceComponent);
    const c = f.componentInstance;
    f.detectChanges(); // ngOnInit first: it reads the (empty) route params
    c.setSpace({ id: 's1', type: 'company' });
    f.detectChanges();
    vi.advanceTimersByTime(5); // subscribeForSpaceChanges runs in a timeout
    spaceWatch('s1').next({
      id: 's1',
      type: 'company',
      dbo: { title: 'Acme' } as never,
    });
    expect(c.spaceDbo?.title).toBe('Acme');

    c.setSpace({ id: 's2', type: 'company' });
    f.detectChanges();
    vi.advanceTimersByTime(5);
    spaceWatch('s1').next({
      id: 's1',
      type: 'company',
      dbo: { title: 'Stale' } as never,
    });
    expect(c.spaceDbo?.title).not.toBe('Stale');
    spaceWatch('s2').next({
      id: 's2',
      type: 'company',
      dbo: { title: 'Rocket' } as never,
    });
    expect(c.spaceDbo?.title).toBe('Rocket');
  });

  it('keeps a live watch open when the same space is set again', () => {
    const f = TestBed.createComponent(TestSpaceComponent);
    const c = f.componentInstance;
    f.detectChanges();
    c.setSpace({ id: 's1', type: 'company' });
    f.detectChanges();
    c.setSpace({ id: 's1', type: 'team' }); // same ID, e.g. a type update
    f.detectChanges();
    c.items['s1'].next('a');
    expect(c.received).toEqual(['s1:a']);
  });

  it("keeps SpaceModuleBaseComponent's module record watch open", () => {
    const f = TestBed.createComponent(TestSpaceModuleComponent);
    const c = f.componentInstance;
    f.detectChanges(); // ngOnInit first: it reads the (empty) route params
    c.setSpace({ id: 's1', type: 'company' });
    f.detectChanges();
    c.moduleService.records['s1'].next({ dbo: { title: 'm1' } });
    expect(c.dbos).toEqual(['m1']);

    c.setSpace({ id: 's2', type: 'company' });
    f.detectChanges();
    c.moduleService.records['s1'].next({ dbo: { title: 'stale' } });
    c.moduleService.records['s2'].next({ dbo: { title: 'm2' } });
    expect(c.dbos).toEqual(['m1', 'm2']);
  });

  describe('current space', () => {
    const open = () => {
      const f = TestBed.createComponent(TestSpaceComponent);
      f.detectChanges();
      f.componentInstance.setSpace({ id: 's1', type: 'club' });
      writeCurrentSpace({ id: 's1', type: 'club' });
      f.detectChanges();
      vi.advanceTimersByTime(5);
      return f.componentInstance;
    };
    const load = (id: string, status?: string) =>
      spaceWatch(id).next({
        id,
        type: 'club',
        dbo: { title: 'Club', type: 'club', status } as never,
      });

    it('keeps remembering an active space', () => {
      open();
      load('s1');
      load('s1', 'active');
      expect(readCurrentSpace()?.id).toBe('s1');
    });

    it('forgets the space once it is archived, and still shows it', () => {
      const c = open();
      load('s1', 'archived');
      expect(readCurrentSpace()).toBeUndefined();
      expect(c.spaceDbo?.status).toBe('archived');
    });

    it('remembers the space again once it is restored', () => {
      open();
      load('s1', 'archived');
      load('s1', 'active');
      expect(readCurrentSpace()).toEqual({ id: 's1', type: 'club' });
    });

    it('does not replace a space opened since then with the restored one', () => {
      open();
      load('s1', 'archived');
      writeCurrentSpace({ id: 's2', type: 'club' });
      load('s1', 'active');
      expect(readCurrentSpace()?.id).toBe('s2');
    });

    it('does not remember an archived space that is gone', () => {
      open();
      load('s1', 'archived');
      spaceWatch('s1').next({ id: 's1', type: 'club', dbo: null });
      expect(readCurrentSpace()).toBeUndefined();
    });

    it('does not forget another space', () => {
      open();
      writeCurrentSpace({ id: 's2', type: 'club' });
      load('s1', 'archived');
      expect(readCurrentSpace()?.id).toBe('s2');
    });
  });
});
