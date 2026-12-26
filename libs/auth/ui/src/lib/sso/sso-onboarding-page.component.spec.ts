import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { SneatUserService } from '@sneat/auth-core';
import { SpaceService } from '@sneat/space-services';
import { of } from 'rxjs';
import { SsoOnboardingPageComponent } from './sso-onboarding-page.component';

describe('SsoOnboardingPageComponent', () => {
  it('offers only spaces the user manages that are not archived', async () => {
    const space = (roles: string[], status?: string) => ({
      title: 'Space',
      type: 'company',
      roles,
      ...(status ? { status } : {}),
    });
    await TestBed.configureTestingModule({
      imports: [SsoOnboardingPageComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap({}) } },
        },
        { provide: Router, useValue: { navigate: vi.fn() } },
        {
          provide: SneatUserService,
          useValue: {
            userState: of({
              record: {
                spaces: {
                  owned: space(['owner']),
                  administered: space(['admin'], 'active'),
                  joined: space(['member']),
                  archived: space(['owner'], 'archived'),
                },
              },
            }),
          },
        },
      ],
    })
      .overrideComponent(SsoOnboardingPageComponent, {
        set: {
          imports: [],
          providers: [{ provide: SpaceService, useValue: {} }],
          schemas: [CUSTOM_ELEMENTS_SCHEMA],
        },
      })
      .compileComponents();
    const page = TestBed.createComponent(SsoOnboardingPageComponent)
      .componentInstance as unknown as {
      manageableSpaces(): [string, unknown][];
    };

    expect(page.manageableSpaces().map(([id]) => id)).toEqual([
      'owned',
      'administered',
    ]);
  });
});
