import { PlayerEvent } from 'bitmovin-player';
import { AdSkipButton } from '../../../src/ts/components/ads/AdSkipButton';
import { UIInstanceManager } from '../../../src/ts/UIManager';
import { MockHelper, TestingPlayerAPI } from '../../helper/MockHelper';
import { StatusAnnouncer } from '../../../src/ts/utils/StatusAnnouncer';

describe('AdSkipButton', () => {
  let playerMock: TestingPlayerAPI;
  let uiInstanceManagerMock: UIInstanceManager;
  let announceMock: jest.Mock;

  beforeEach(() => {
    playerMock = MockHelper.getPlayerMock();
    uiInstanceManagerMock = MockHelper.getUiInstanceManagerMock();
    announceMock = jest.fn();
    uiInstanceManagerMock.announce = announceMock;
    const adSkipButton = new AdSkipButton();
    // The label lookup needs the build-time CSS prefix, which unit tests do not have
    jest.spyOn(adSkipButton, 'setText').mockImplementation(() => undefined);
    adSkipButton.configure(playerMock, uiInstanceManagerMock);
  });

  const playAt = (time: number) => {
    (playerMock.getCurrentTime as jest.Mock).mockReturnValue(time);
    playerMock.eventEmitter.fireEvent({ type: playerMock.exports.PlayerEvent.TimeChanged, timestamp: 0, time });
  };

  it('should announce once when the ad becomes skippable', () => {
    (playerMock.getCurrentTime as jest.Mock).mockReturnValue(0);
    playerMock.eventEmitter.fireAdStartedEvent({ id: 'ad-1', skippableAfter: 5 });
    playAt(4);

    expect(announceMock).not.toHaveBeenCalled();

    playAt(5);
    playAt(6);

    expect(announceMock).toHaveBeenCalledTimes(1);
    expect(announceMock).toHaveBeenCalledWith('You can skip the ad now', {
      oncePer: { topic: 'adSkippable', subject: 'ad-1' },
    });
  });

  it('should announce again for the next skippable ad', () => {
    (playerMock.getCurrentTime as jest.Mock).mockReturnValue(0);
    playerMock.eventEmitter.fireAdStartedEvent({ skippableAfter: 0 });
    playerMock.eventEmitter.fireAdStartedEvent({ skippableAfter: 0 });

    expect(announceMock).toHaveBeenCalledTimes(2);
  });

  describe('with a real announcer', () => {
    let announcedMessages: string[];

    beforeEach(() => {
      const announcer = new StatusAnnouncer();
      announcedMessages = [];
      jest.spyOn(announcer['statusRegion'], 'announce').mockImplementation(message => announcedMessages.push(message));
      announceMock.mockImplementation((message, options) => announcer.announce(message, options));
      uiInstanceManagerMock.forgetAnnounced = topic => announcer.forgetAnnounced(topic);
      (playerMock.getCurrentTime as jest.Mock).mockReturnValue(0);
    });

    it('should not announce the current ad again when its start is replayed', () => {
      playerMock.eventEmitter.fireAdStartedEvent({ id: 'ad-1', skippableAfter: 0 });
      playerMock.eventEmitter.fireAdStartedEvent({ id: 'ad-1', skippableAfter: 0, uiSourced: true });

      expect(announcedMessages).toEqual(['You can skip the ad now']);
    });

    it.each([PlayerEvent.AdFinished, PlayerEvent.AdSkipped, PlayerEvent.AdError])(
      'should announce the next ad with the same id after %s',
      adEndEvent => {
        playerMock.eventEmitter.fireAdStartedEvent({ id: 'ad-1', skippableAfter: 0 });
        playerMock.eventEmitter.fireEvent({ type: adEndEvent, timestamp: 0 });
        playerMock.eventEmitter.fireAdStartedEvent({ id: 'ad-1', skippableAfter: 0 });

        expect(announcedMessages).toEqual(['You can skip the ad now', 'You can skip the ad now']);
      },
    );
  });

  it('should not announce for an ad that cannot be skipped', () => {
    playerMock.eventEmitter.fireAdStartedEvent({ skippableAfter: -1 });
    playAt(30);

    expect(announceMock).not.toHaveBeenCalled();
  });
});
