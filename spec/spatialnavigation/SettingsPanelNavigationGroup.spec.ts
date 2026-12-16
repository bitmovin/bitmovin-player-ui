import { SettingsPanel, SettingsPanelConfig } from '../../src/ts/components/settings/SettingsPanel';
import { InteractiveSettingsPanelItem } from '../../src/ts/components/settings/InteractiveSettingsPanelItem';
import { SettingsPanelItem, SettingsPanelItemConfig } from '../../src/ts/components/settings/SettingsPanelItem';
import { SettingsPanelPage } from '../../src/ts/components/settings/SettingsPanelPage';
import { SettingsPanelNavigationGroup } from '../../src/ts/spatialnavigation/SettingsPanelNavigationGroup';
import { SettingsPanelSelectOption } from '../../src/ts/components/settings/SettingsPanelSelectOption';
import { SettingsPanelPageBackButton } from '../../src/ts/components/settings/SettingsPanelPageBackButton';
import { SelectBox } from '../../src/ts/components/settings/SelectBox';
import { Label, LabelConfig } from '../../src/ts/components/labels/Label';
import { Button, ButtonConfig } from '../../src/ts/components/buttons/Button';
import { MockHelper } from '../helper/MockHelper';

type Item = InteractiveSettingsPanelItem<SettingsPanelItemConfig>;

describe('SettingsPanelNavigationGroup', () => {
  let settingsPanel: SettingsPanel<SettingsPanelConfig>;
  let items: Item[];
  let group: SettingsPanelNavigationGroup;

  beforeEach(() => {
    items = ['First', 'Second', 'Third'].map(label => new InteractiveSettingsPanelItem({ label, tabIndex: 0 }));
    settingsPanel = new SettingsPanel({ components: [new SettingsPanelPage({ components: items })] });
    document.body.appendChild(settingsPanel.getDomElement().get(0));
    group = new SettingsPanelNavigationGroup(settingsPanel);
  });

  afterEach(() => {
    group.release();
    document.body.innerHTML = '';
  });

  it.each`
    key       | expected
    ${'Home'} | ${0}
    ${'End'}  | ${2}
  `('should make the item that $key focuses the active component', ({ key, expected }) => {
    group.enable();
    group['focusComponent'](items[1]);

    const event = press(key);

    expect(group.getActiveComponent()).toBe(items[expected]);
    expect(document.activeElement).toBe(items[expected].getDomElement().get(0));
    expect(event.defaultPrevented).toBe(true);
  });

  it.each`
    keyCode | expected
    ${36}   | ${0}
    ${35}   | ${2}
  `('should handle keyCode $keyCode without a key before the settings panel sees it', ({ keyCode, expected }) => {
    const panelKeyDownHandler = jest.fn();
    settingsPanel.getDomElement().get(0).addEventListener('keydown', panelKeyDownHandler);
    group.enable();
    group['focusComponent'](items[1]);

    const event = new KeyboardEvent('keydown', { keyCode, bubbles: true, cancelable: true } as KeyboardEventInit);
    // jsdom defaults `key` to an empty string, while old engines leave it undefined
    Object.defineProperty(event, 'key', { value: undefined });
    document.activeElement.dispatchEvent(event);

    expect(group.getActiveComponent()).toBe(items[expected]);
    expect(document.activeElement).toBe(items[expected].getDomElement().get(0));
    expect(event.defaultPrevented).toBe(true);
    expect(panelKeyDownHandler).not.toHaveBeenCalled();
  });

  it('should skip hidden items on End', () => {
    items[2].hide();
    group.enable();

    press('End');

    expect(group.getActiveComponent()).toBe(items[1]);
  });

  it('should skip the label of a title row on Home', () => {
    group.release();
    document.body.innerHTML = '';
    const titleRow = new SettingsPanelItem({ label: 'Title', isSetting: false });
    settingsPanel = new SettingsPanel({ components: [new SettingsPanelPage({ components: [titleRow, ...items] })] });
    document.body.appendChild(settingsPanel.getDomElement().get(0));
    group = new SettingsPanelNavigationGroup(settingsPanel);
    group.enable();
    group['focusComponent'](items[2]);

    press('Home');

    expect(group.getActiveComponent()).toBe(items[0]);
  });

  it('should leave Home and End alone while the group is disabled', () => {
    group.enable();
    group.disable();

    const event = press('End');

    expect(event.defaultPrevented).toBe(false);
  });

  it('should stop handling Home and End once released', () => {
    group.enable();
    group.release();

    const event = press('End');

    expect(event.defaultPrevented).toBe(false);
  });

  function press(key: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
  }
});

// Real components are used deliberately: which children count as navigation targets depends on their
// configured tabIndex and visibility.

describe('SettingsPanelNavigationGroup', () => {
  let settingsPanel: SettingsPanel<SettingsPanelConfig>;
  let page: SettingsPanelPage;

  const createGroup = (...items: SettingsPanelItem<SettingsPanelItemConfig>[]) => {
    // Configuring adds the setting components of the items as their children, like in a running UI.
    const playerMock = MockHelper.getPlayerMock();
    const uiInstanceManagerMock = MockHelper.getUiInstanceManagerMock();
    items.forEach(item => item.configure(playerMock, uiInstanceManagerMock));
    page = new SettingsPanelPage({ components: items });
    settingsPanel = new SettingsPanel({ components: [page] });
    return new SettingsPanelNavigationGroup(settingsPanel);
  };

  const createSelectOption = (value: string) =>
    new SettingsPanelSelectOption({ label: value, settingComponent: new SelectBox(), settingsValue: value });

  describe('getComponents', () => {
    describe('when a title row only contains a label (e.g. a list box title)', () => {
      let titleLabel: Label<LabelConfig>;
      let firstOption: SettingsPanelSelectOption;
      let navigationGroup: SettingsPanelNavigationGroup;

      beforeEach(() => {
        titleLabel = new Label<LabelConfig>({ text: 'Subtitles' });
        firstOption = createSelectOption('off');
        navigationGroup = createGroup(
          new SettingsPanelItem({ label: titleLabel, isSetting: false }),
          firstOption,
          createSelectOption('en'),
        );
      });

      it('should not include the title label', () => {
        expect(navigationGroup.getComponents()).not.toContain(titleLabel);
      });

      it('should focus the first option first', () => {
        navigationGroup.focusFirstComponent();

        expect(navigationGroup.getActiveComponent()).toBe(firstOption);
      });
    });

    describe('when a title row contains a back button (e.g. a sub-page title)', () => {
      it('should include the back button and other focusable children', () => {
        const backButton = new SettingsPanelPageBackButton({
          text: 'Back',
          container: new SettingsPanel({ components: [new SettingsPanelPage({})] }),
        });
        const rightButton = new Button<ButtonConfig>({});
        const navigationGroup = createGroup(
          new SettingsPanelItem({ label: backButton, settingComponent: rightButton, isSetting: false }),
          createSelectOption('auto'),
        );

        const components = navigationGroup.getComponents();

        expect(components).toContain(backButton);
        expect(components).toContain(rightButton);
      });
    });

    describe('when a setting row contains a label and a setting component', () => {
      it('should include both, regardless of their tabIndex', () => {
        const label = new Label<LabelConfig>({ text: 'Quality' });
        const selectBox = new SelectBox();
        const navigationGroup = createGroup(new SettingsPanelItem({ label, settingComponent: selectBox }));

        const components = navigationGroup.getComponents();

        expect(components).toContain(label);
        expect(components).toContain(selectBox);
      });
    });
  });
});
