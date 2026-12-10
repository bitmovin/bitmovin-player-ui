import { Container, ContainerConfig } from '../components/Container';
import { Component, ComponentConfig } from '../components/Component';
import { getComponentInDirection } from './NavigationAlgorithm';
import { resolveAllComponents } from './helper/resolveAllComponents';
import { NodeEventSubscriber } from './NodeEventSubscriber';
import { isFocusable, isSettingsPanel } from './TypeGuards';
import {
  Action,
  ActionCallback,
  AfterNavigationCallback,
  AnyComponent,
  Callback,
  Direction,
  Focusable,
  NavigationCallback,
} from './types';
import { FocusableContainer } from './FocusableContainer';
import { toHtmlElement } from './helper/toHtmlElement';

/**
 * Native form fields the browser focuses without a configured `tabIndex`, e.g. the `<select>` of a `SelectBox`.
 */
const NATIVE_FORM_FIELDS = ['SELECT', 'INPUT', 'TEXTAREA'];

/**
 * Whether spatial navigation can move the focus to the component: a component with a configured `tabIndex`, or a
 * visible native form field that is not disabled. Components that only lost their `tabIndex`, like an ad click-through
 * overlay without a URL, can't take the focus.
 */
function canTakeFocus(component: Focusable): boolean {
  if (isFocusable(component)) {
    return true;
  }
  if (component instanceof FocusableContainer || !component.isShown()) {
    return false;
  }
  const element = toHtmlElement(component);
  return (
    Boolean(element) &&
    NATIVE_FORM_FIELDS.indexOf(element.tagName) !== -1 &&
    !(element as HTMLSelectElement).disabled &&
    !isInsideHiddenComponent(element, `${component.getConfig().cssPrefix}-hidden`)
  );
}

/**
 * Whether the element is inside a hidden component, e.g. a settings row that hides itself because its select box
 * offers no choice. The component of the element itself can still count as shown then.
 */
function isInsideHiddenComponent(element: HTMLElement, hiddenClass: string): boolean {
  for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor.classList.contains(hiddenClass)) {
      return true;
    }
  }
  return false;
}

/**
 * Used as part of spatial navigation. Groups together different components to which you can navigate to, in a single
 * navigation group.
 *
 * Responsible for finding elements in direction on navigation and for tracking active element inside the group.
 * Triggers blur and focus on element when active element is changed, as well as click on element on `Action.SELECT`.
 * Will call `hideUi()` on passed in container if `Action.BACK` is called.
 *
 * To have more control over grouping related elements together, you can use `FocusableContainer`.
 *
 * Example 1:
 * <code>
 *   new RootNavigationGroup(uiContainer, playbackToggleOverlay, seekBar, bottomControlBar, titleBar)
 * </code>
 *
 * In this example all components which are passed to the `RootNavigationGroup` will be navigable on a 'flat' hierarchy.
 * Elements form within the bottomControlBar and the titleBar will be resolved lazily and it's possible to navigate
 * from/to every element.
 *
 * Example 2:
 * <code>
 *   new RootNavigationGroup(
 *     uiContainer, playbackToggleOverlay, seekBar, new FocusableContainer(bottomControlBar, playbackToggleButton), new FocusableContainer(titleBar)
 *   )
 * </code>
 *
 * In this example the bottomControlBar and the titleBar are considered as a group of elements. Their components
 * will still be resolved lazily, but the navigation will target the whole container instead of the individual
 * components. In addition, a primary component can be set for each `FocusableContainer`, which will be component that
 * receives focus first when the container is focused.
 *
 * @category Components
 */
export class NavigationGroup {
  protected activeComponent?: AnyComponent;
  private activeComponentBeforeDisable?: AnyComponent;
  private readonly _components: Focusable[];
  private removeElementHoverEventListeners = () => {};
  private readonly eventSubscriber: NodeEventSubscriber;

  constructor(
    public readonly container: Container<ContainerConfig>,
    ...components: Focusable[]
  ) {
    this._components = components;
    this.eventSubscriber = new NodeEventSubscriber();
  }

  // Dynamically resolve all components within this group respecting FocusableContainers.
  protected getComponents(): Focusable[] {
    const componentsToConsider: Focusable[] = [];
    const focusableContainers = this._components
      .filter(component => component instanceof FocusableContainer)
      .map(component => component as FocusableContainer);

    if (this.activeComponent) {
      const activeFocusableContainer = this.getActiveFocusableContainer();
      if (activeFocusableContainer) {
        // If the active component is wihtin a focusable container, we want to include all components of that container.
        componentsToConsider.push(...activeFocusableContainer.components);
      } else {
        // If the active component is not within a focusable container, we only want to include the container itself.
        componentsToConsider.push(...focusableContainers);
      }
    }

    // Add all non-focusable containers components and flat map other containers
    const components = this._components.filter(component => !(component instanceof FocusableContainer));
    components.forEach(component => {
      if (component instanceof Container) {
        componentsToConsider.push(...resolveAllComponents(component));
      } else {
        componentsToConsider.push(component);
      }
    });

    return componentsToConsider.filter(component => isFocusable(component));
  }

  /**
   * If overwritten, allows to implement custom navigation behavior. Per default, the internal handler will still be
   * executed. To prevent execution of the default navigation handler, call `preventDefault()`. Return `true` if your
   * handler consumed the navigation event. Return `false` or `undefined` if it did not. Consumed events will not be
   * handled any further by spatial navigation.
   *
   * @param direction {Direction} The direction to move along
   * @param target {AnyComponent} The target component for the event
   * @param preventDefault {() => void} A function that, when called, will prevent the execution of the default handler
   * @returns `true` if the event was handled, `false` or `undefined` otherwise
   */
  public onNavigation?: NavigationCallback;

  /**
   * If overwritten, allows to implement custom action behavior. Per default, the internal handler will still be
   * executed. To prevent execution of the default action handler, call `preventDefault()`. Return `true` if your
   * handler consumed the action event. Return `false` or `undefined` if it did not. Consumed events will not be
   * handled any further by spatial navigation.
   *
   * @param action {Action} The action that was called
   * @param target {AnyComponent} The target component that action was called on
   * @param preventDefault {() => void} A function that, when called, will prevent the execution of the default handler
   * @returns `true` if the event was handled, `false` or `undefined` otherwise
   */
  public onAction?: ActionCallback;

  /**
   * If overwritten, it is called when a directional navigation finished.
   *
   * Will be called after the navigation finished regardless if the navigation was successful or not.
   * If navigation was not successful, the target element will be `undefined`. This can be used for implementing a
   * custom behavior when the user navigations at the edge of the spatial components. E.g., presenting an additional
   * overlay when pressing a direction while the last component is already focused.
   *
   * @param direction {Direction} The direction to move along
   * @param target {AnyComponent | undefined} The focused target element for the event or `undefined` if no target
   *    was found
   */
  public afterNavigation?: AfterNavigationCallback;

  /**
   * Returns the active HTMLElement.
   */
  public getActiveComponent(): AnyComponent | undefined {
    return this.activeComponent;
  }

  protected focusComponent(component: Focusable): void {
    let targetComponent: AnyComponent;

    if (component instanceof FocusableContainer) {
      targetComponent = component.primaryComponent;
    } else {
      targetComponent = component;
    }

    // A focusable container without any focusable component has nothing to focus
    if (!targetComponent) {
      return;
    }

    this.blurActiveComponent();
    this.activeComponent = targetComponent;
    toHtmlElement(this.activeComponent).focus();
  }

  private blurActiveComponent(): void {
    if (!this.activeComponent) {
      return;
    }

    toHtmlElement(this.activeComponent).blur();
  }

  public focusFirstComponent(): void {
    for (const component of this.getComponents()) {
      const target = this.resolveFocusTarget(component);
      if (target) {
        this.focusComponent(target);
        return;
      }
    }
  }

  /**
   * Resolves the component that focusing the given one would focus, if it can take the focus.
   *
   * A focusable container resolves to its primary component, or to its first focusable component when the primary
   * one cannot take the focus. An empty container resolves to nothing.
   */
  private resolveFocusTarget(component: Focusable | undefined): AnyComponent | undefined {
    if (component instanceof FocusableContainer) {
      const primaryComponent = component.primaryComponent;
      return primaryComponent && canTakeFocus(primaryComponent) ? primaryComponent : component.components[0];
    }

    return component && canTakeFocus(component) ? component : undefined;
  }

  /**
   * Focuses the given component if it can still take the focus, else the first component that can. Does nothing when
   * no component can take the focus.
   *
   * A component remembered by this group can become unavailable in the meantime, e.g. hidden or removed from the
   * tab order like an ad click-through overlay without a URL.
   */
  private focusComponentOrFirst(component: AnyComponent | undefined): void {
    const target = this.resolveFocusTarget(component);
    if (target) {
      this.focusComponent(target);
    } else {
      this.focusFirstComponent();
    }
  }

  protected defaultNavigationHandler(direction: Direction): boolean {
    if (!this.activeComponent) {
      return false;
    }

    const notifyAfterNavigation = (target?: Focusable) => {
      const selectedComponent = target instanceof FocusableContainer ? target.primaryComponent : target;

      if (this.afterNavigation) {
        this.afterNavigation(direction, selectedComponent);
      }
    };

    const containerContainingActiveComponent = this.getActiveFocusableContainer();
    if (containerContainingActiveComponent) {
      const targetComponent = getComponentInDirection(
        this.activeComponent,
        containerContainingActiveComponent.components,
        direction,
      );

      if (targetComponent) {
        this.focusComponent(targetComponent);
        notifyAfterNavigation(targetComponent);
        return true;
      }
    }

    // If no component was found within the container itself, check all components within the group. Focusable
    // containers without an available focus target are left out, so navigation continues past them.
    const candidates = this.getComponents().filter(component => this.resolveFocusTarget(component));
    const targetComponent = this.resolveFocusTarget(
      getComponentInDirection(this.activeComponent, candidates, direction),
    );

    if (targetComponent) {
      this.focusComponent(targetComponent);
      notifyAfterNavigation(targetComponent);
      return true;
    }

    notifyAfterNavigation(targetComponent);
    return false;
  }

  protected defaultActionHandler(action: Action): boolean {
    switch (action) {
      case Action.SELECT: {
        // Captured before the click: opening a list box disables this group, which clears the active component.
        const component = this.activeComponent;
        if (!component) {
          return false;
        }
        if (!canTakeFocus(component)) {
          // Never activate a component that became unavailable while focused. Move the focus to one the viewer can
          // see and act on instead; activating that one is left to the next SELECT.
          this.focusFirstComponent();
          return true;
        }
        toHtmlElement(component).click();
        return true;
      }
      case Action.BACK:
        this.container.hide();
        return true;
    }

    return false;
  }

  private handleInput<T>(data: T, defaultHandler: (data: T) => boolean, userHandler?: Callback<T>): boolean {
    let handleDefault = true;
    const preventDefault = () => (handleDefault = false);
    let handled = false;

    if (userHandler && this.activeComponent) {
      handled = Boolean(userHandler(data, this.activeComponent, preventDefault));
    }

    if (handleDefault) {
      const defaultHandled = defaultHandler.call(this, data);
      handled = handled || defaultHandled;
    }

    return handled;
  }

  /**
   * Handles a navigation event.
   *
   * @param direction The direction of the navigation event
   * @returns true if navigation was successful, false otherwise
   */
  public handleNavigation(direction: Direction): boolean {
    if (!this.activeComponent) {
      // If we do not have an active element, the active element has been disabled by a mouseleave
      // event. We should continue the navigation at the exact place where we left off.
      this.focusComponentOrFirst(this.activeComponentBeforeDisable);
      return Boolean(this.activeComponent);
    }

    // eslint-disable-next-line @typescript-eslint/unbound-method
    return this.handleInput(direction, this.defaultNavigationHandler, this.onNavigation);
  }

  /**
   * Handles an action event.
   *
   * @param action The action of the event
   */
  public handleAction(action: Action): boolean {
    // eslint-disable-next-line @typescript-eslint/unbound-method
    return this.handleInput(action, this.defaultActionHandler, this.onAction);
  }

  /**
   * Disable navigation group
   *
   * Call blur on active element, set as undefined, and track it as element before disable.
   */
  public disable(): void {
    if (this.activeComponent) {
      this.activeComponentBeforeDisable = this.activeComponent;
      this.blurActiveComponent();
      this.activeComponent = undefined;
    }

    // A settings panel that is actually hidden must start from its first item when it is reopened.
    // Keep the saved component while the visible panel is only interrupted by another group (e.g. a pause ad),
    // including when the panel was already disabled before its hide event arrives.
    if (isSettingsPanel(this.container) && !this.container.isShown()) {
      this.clearActiveComponentBeforeDisable();
    }
  }

  protected clearActiveComponentBeforeDisable(): void {
    this.activeComponentBeforeDisable = undefined;
  }

  protected getActiveComponentBeforeDisable(): AnyComponent | undefined {
    return this.activeComponentBeforeDisable;
  }

  /**
   * Enable navigation group
   *
   * Sets active element to either element that was active before disable, or first element of tracked elements.
   * A settings panel that was closed focuses its first element when it is reopened. An element that can no longer take
   * the focus is not restored.
   */
  public enable(): void {
    this.focusComponentOrFirst(this.activeComponentBeforeDisable);
    this.activeComponentBeforeDisable = undefined;

    this.trackElementHover();
  }

  /**
   * Adds event listener for `mouseenter` on tracked elements to ensure tracking of active element will work together
   * in combination of using mouse and key events.
   */
  private trackElementHover(): void {
    this.removeElementHoverEventListeners();

    const componentsToConsider: Component<ComponentConfig>[] = [];
    this.getComponents().forEach(component => {
      let elementsToConsider: Component<ComponentConfig>[];
      if (component instanceof Container) {
        elementsToConsider = resolveAllComponents(component);
      } else if (component instanceof FocusableContainer) {
        elementsToConsider = resolveAllComponents(component.container);
      } else {
        elementsToConsider = [component];
      }

      elementsToConsider.forEach(component => {
        componentsToConsider.push(component);
      });
    });

    const removeEventListenerFunctions = componentsToConsider
      .map(component => {
        return { component, element: toHtmlElement(component) };
      })
      .map(({ element, component }) => {
        const enterListener = () => {
          // A registered component can stop being focusable while its listener stays attached, e.g. an ad click
          // overlay whose click-through URL was cleared. Hovering it must not focus it again.
          if (canTakeFocus(component)) {
            this.focusComponent(component);
          }
        };
        const exitListener = () => this.disable();

        this.eventSubscriber.on(element, 'mouseenter', enterListener);
        this.eventSubscriber.on(element, 'mouseleave', exitListener);

        return () => {
          this.eventSubscriber.off(element, 'mouseenter', enterListener);
          this.eventSubscriber.off(element, 'mouseleave', exitListener);
        };
      });

    this.removeElementHoverEventListeners = () => removeEventListenerFunctions.forEach(fn => fn());
  }

  /**
   * Dispose of navigation group
   */
  public release(): void {
    this.eventSubscriber.release();
    this.activeComponent = undefined;
    this._components.splice(0, this._components.length);
    this.removeElementHoverEventListeners();
  }

  private getActiveFocusableContainer(): FocusableContainer | undefined {
    if (!this.activeComponent) {
      return undefined;
    }

    return this._components
      .filter(component => component instanceof FocusableContainer)
      .map(component => component as FocusableContainer)
      .find(container => container.components.includes(this.activeComponent));
  }
}
