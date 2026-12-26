import {
  ChangeDetectionStrategy,
  Component,
  computed,
  Input,
  signal,
  inject,
  input
} from '@angular/core';
import {
  IonIcon,
  IonItem,
  IonLabel,
  MenuController,
  NavController,
} from '@ionic/angular';
import { ISneatUserState, SneatUserService } from '@sneat/auth-core';
import { UserRequiredFieldsService } from '@sneat/auth-ui';
import { isSpaceArchived, SpaceType } from '@sneat/core';
import {
  ISpaceContext,
  spaceContextFromBrief,
  zipMapBriefsWithIDs,
} from '@sneat/space-models';
import { ClassName, SneatBaseComponent } from '@sneat/ui';
import {
  EXCLUDED_PARENT_SPACE_IDS,
  isSpaceVisibleForParentFilter,
} from '../space-visibility-filter';
import { SpacesListComponent } from '../spaces-list';

@Component({
  selector: 'sneat-spaces-menu',
  templateUrl: './spaces-menu.component.html',
  imports: [SpacesListComponent, IonItem, IonLabel, IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: ClassName,
      useValue: 'SpacesMenuComponent',
    },
    UserRequiredFieldsService,
  ],
})
export class SpacesMenuComponent extends SneatBaseComponent {
  readonly userService = inject(SneatUserService);
  private readonly navController = inject(NavController);
  private readonly menuController = inject(MenuController);

  readonly spacesLabel = input('Spaces');
  readonly pathPrefix = input('/space');
  readonly parentSpaceID = input<string | undefined>(undefined);
  readonly excludedParentSpaceIDs = input<readonly string[] | undefined>(
    undefined,
  );
  private readonly defaultExcludedParentSpaceIDs = inject(
    EXCLUDED_PARENT_SPACE_IDS,
  );

  // TODO: Skipped for migration because:
  //  This input is used in a control flow expression (e.g. `@if` or `*ngIf`)
  //  and migrating would break narrowing currently.
  @Input() spaceType?: SpaceType;

  protected readonly $userSpaces = signal<ISpaceContext[] | undefined>(
    undefined,
  );

  protected readonly $userID = signal<string>('');

  protected readonly $spacesToShow = computed<ISpaceContext[]>(() => {
    const userSpaces = this.$userSpaces();
    const filterOptions = {
      parentSpaceID: this.parentSpaceID(),
      excludedParentSpaceIDs:
        this.excludedParentSpaceIDs() ?? this.defaultExcludedParentSpaceIDs,
    };
    const filteredByParent = userSpaces?.filter((t) =>
      isSpaceVisibleForParentFilter(t.brief?.parentSpaceID, filterOptions),
    );
    const spaces =
      (this.spaceType
        ? filteredByParent?.filter((t) => t.type === this.spaceType)
        : filteredByParent) || [];
    if (!this.spaceType && !this.parentSpaceID()) {
      const addPseudoSpace = (type: 'family' | 'personal'): void => {
        if (!spaces.some((t) => t.type === type)) {
          spaces.push({
            id: '',
            type,
            brief: userSpaces
              ? {
                  type,
                  title: '',
                }
              : undefined, // define brief indicates we have user record loaded
          });
        }
      };
      addPseudoSpace('family');
      addPseudoSpace('personal');
    }
    const sortOrder: Record<string, number> = {
      family: 1,
      personal: 2,
    };
    spaces.sort((a: ISpaceContext, b: ISpaceContext) => {
      // Determine the sorting priority (lower values mean higher priority)
      const priorityA = (a.type && sortOrder[a.type]) ?? 3; // Default to 3 for all other types
      const priorityB = (b.type && sortOrder[b.type]) ?? 3;

      // Compare priority first
      if (priorityA !== priorityB) {
        return priorityA - priorityB;
      }

      // If same priority, sort by title alphabetically
      return a.brief?.title.localeCompare(b.brief?.title || '') || 0;
    });
    return spaces;
  });

  private onUserStateChanged = (user: ISneatUserState): void => {
    this.$userID.set(user.user?.uid || '');
    if (!user?.record) {
      this.$userSpaces.set(undefined);
      return;
    }

    this.$userSpaces.set(
      user?.record?.spaces
        ? zipMapBriefsWithIDs(user?.record?.spaces)
            .filter((t) => !isSpaceArchived(t.brief))
            .map((t) => spaceContextFromBrief(t.id, t.brief))
        : [],
    );
  };

  protected readonly $familySpace = signal<ISpaceContext | undefined>(
    undefined,
  );

  constructor() {
    super();
    const userService = this.userService;

    userService.userState.pipe(this.takeUntilDestroyed()).subscribe({
      next: this.onUserStateChanged,
    });
  }

  protected closeMenu(): void {
    this.menuController
      .close()
      .catch(this.errorLogger.logErrorHandler('Failed to close teams menu'));
  }
}
