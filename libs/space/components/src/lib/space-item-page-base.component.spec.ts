import { Component, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, ParamMap } from '@angular/router';
import { NavController } from '@ionic/angular';
import { SneatUserService } from '@sneat/auth-core';
import { ErrorLogger } from '@sneat/core';
import { SpaceService } from '@sneat/space-services';
import { ClassName } from '@sneat/ui';
import { BehaviorSubject, NEVER, Subject } from 'rxjs';
import { SpaceComponentBaseParams } from './space-component-base-params.service';
import { SpaceItemPageBaseComponent } from './space-item-page-base.component';

// Regression test for sneat-co/sneat-libs#226 on item pages: a route change
// to another space and item sets the new space before the constructor's
// effect announces it. The item watch used to be guarded by
// spaceIDChanged$, whose replay of the previous space ID ended the new watch
// at once, so the item never loaded.

interface Item {
  title: string;
}

class TestItemService {
  readonly items: Record<string, Subject<{ id: string; dbo: Item }>> = {};
  watchSpaceItemByIdWithSpaceRef(space: { id: string }, id: string) {
    const key = `${space.id}/${id}`;
    const s = new Subject<{ id: string; dbo: Item }>();
    this.items[key] = s;
    return s;
  }
}

const itemService = new TestItemService();

@Component({ selector: 'sneat-test-item-page', template: '' })
class TestItemPageComponent extends SpaceItemPageBaseComponent<Item, Item> {
  constructor() {
    super('items', 'contact', itemService as never);
  }

  get itemTitle() {
    return this.$item().dbo?.title;
  }

  protected override briefs() {
    return undefined;
  }
}

const params = (spaceID: string, contactID: string) =>
  convertToParamMap({ spaceType: 'company', spaceID, contactID });

describe('SpaceItemPageBaseComponent item watch (sneat-libs#226)', () => {
  let paramMap: BehaviorSubject<ParamMap>;

  beforeEach(() => {
    vi.useFakeTimers();
    paramMap = new BehaviorSubject(params('s1', 'c1'));
    TestBed.configureTestingModule({
      providers: [
        { provide: ClassName, useValue: 'TestItemPageComponent' },
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: ErrorLogger,
          useValue: { logError: vi.fn(), logErrorHandler: () => vi.fn() },
        },
        { provide: NavController, useValue: {} },
        { provide: ActivatedRoute, useValue: { paramMap } },
        { provide: SpaceService, useValue: { watchSpace: () => NEVER } },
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

  it('loads the new item after a route switch to another space and item', () => {
    const f = TestBed.createComponent(TestItemPageComponent);
    const c = f.componentInstance;
    f.detectChanges(); // ngOnInit: space s1, item c1
    itemService.items['s1/c1'].next({ id: 'c1', dbo: { title: 'Bob' } });
    expect(c.itemTitle).toBe('Bob');

    paramMap.next(params('s2', 'c2'));
    f.detectChanges(); // the effect announces s2
    itemService.items['s1/c1'].next({ id: 'c1', dbo: { title: 'stale' } });
    itemService.items['s2/c2'].next({ id: 'c2', dbo: { title: 'Carol' } });
    expect(c.itemTitle).toBe('Carol');
  });
});
