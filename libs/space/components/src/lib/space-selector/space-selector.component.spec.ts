import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { MenuController, NavController } from '@ionic/angular';
import { ErrorLogger } from '@sneat/core';
import { SpaceService } from '@sneat/space-services';
import { BehaviorSubject, NEVER } from 'rxjs';
import { SpaceComponentBaseParams } from '../space-component-base-params.service';
import { SpaceSelectorComponent } from './space-selector.component';

describe('SpaceSelectorComponent', () => {
  let paramMap: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let fixture: ComponentFixture<SpaceSelectorComponent>;
  let userState: BehaviorSubject<unknown>;
  const old = {
    title: 'Old club',
    type: 'club',
    roles: [],
    status: 'archived',
  };

  beforeEach(async () => {
    paramMap = new BehaviorSubject(convertToParamMap({}));
    userState = new BehaviorSubject({
      record: {
        title: 'User',
        spaces: {
          active: { title: 'Active', type: 'club', roles: [] },
          old,
        },
      },
    });
    await TestBed.configureTestingModule({
      imports: [SpaceSelectorComponent],
      providers: [
        {
          provide: ErrorLogger,
          useValue: { logError: vi.fn(), logErrorHandler: () => vi.fn() },
        },
        { provide: NavController, useValue: {} },
        { provide: MenuController, useValue: {} },
        { provide: ActivatedRoute, useValue: { paramMap } },
      ],
    })
      .overrideComponent(SpaceSelectorComponent, {
        add: {
          providers: [
            { provide: SpaceService, useValue: { watchSpace: () => NEVER } },
            {
              provide: SpaceComponentBaseParams,
              useValue: {
                userService: { userState, userChanged: NEVER },
                loggerFactory: { getLogger: () => console },
              },
            },
          ],
        },
      })
      .compileComponents();
    fixture = TestBed.createComponent(SpaceSelectorComponent);
  });

  function open(spaceID: string): HTMLElement & { placeholder?: string } {
    paramMap.next(convertToParamMap({ spaceType: 'club', spaceID }));
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('ion-select');
  }

  const options = (select: HTMLElement) =>
    Array.from(select.querySelectorAll('ion-select-option')).map((option) =>
      option.innerHTML.replace(/<!--.*?-->/g, '').trim(),
    );

  it('offers only spaces that are not archived', () => {
    const select = open('active');
    expect(options(select)).toEqual(['Active']);
    expect(select.placeholder).toBeUndefined();
  });

  it('names an open archived space without offering it', () => {
    const select = open('old');
    expect(options(select)).toEqual(['Active']);
    expect(select.placeholder).toBe('Old club (archived)');
  });

  it('marks the open space as archived when there is no other to offer', () => {
    userState.next({ record: { title: 'User', spaces: { old } } });
    expect(options(open('old'))).toEqual(['Old club (archived)']);
  });
});
