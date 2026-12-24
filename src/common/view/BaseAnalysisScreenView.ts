/**
 * BaseAnalysisScreenView.ts
 *
 * Shared shell for analysis screens: background, popup layer ordering, Reset All,
 * and the no-op step used by display nodes that subscribe directly to models.
 */

import { type EmptySelfOptions, optionize } from "scenerystack/phet-core";
import { Node, Rectangle } from "scenerystack/scenery";
import { ResetAllButton } from "scenerystack/scenery-phet";
import { ScreenView, type ScreenViewOptions } from "scenerystack/sim";
import { StringManager } from "../../i18n/StringManager.js";
import WaveComposerColors from "../../WaveComposerColors.js";
import { WaveComposerConstants } from "../../WaveComposerConstants.js";
import type { BaseAnalysisModel } from "../model/BaseAnalysisModel.js";
import { FLAT_RESET_ALL_BUTTON_OPTIONS } from "../WaveComposerButtonOptions.js";

export type BaseAnalysisScreenViewOptions = ScreenViewOptions;

export class BaseAnalysisScreenView extends ScreenView {
  protected readonly popupLayer = new Node();
  private resetAllButton: ResetAllButton | null = null;

  public constructor(providedOptions?: BaseAnalysisScreenViewOptions) {
    const options = optionize<BaseAnalysisScreenViewOptions, EmptySelfOptions, ScreenViewOptions>()(
      {},
      providedOptions,
    );
    super(options);

    const background = new Rectangle(0, 0, this.layoutBounds.width, this.layoutBounds.height, {
      fill: WaveComposerColors.backgroundColorProperty,
    });
    this.addChild(background);
  }

  protected addResetAllButton(model: BaseAnalysisModel, resetView?: () => void): ResetAllButton {
    this.resetAllButton = new ResetAllButton({
      ...FLAT_RESET_ALL_BUTTON_OPTIONS,
      listener: () => {
        model.reset();
        resetView?.();
      },
      right: this.layoutBounds.maxX - WaveComposerConstants.SCREEN_MARGIN,
      bottom: this.layoutBounds.maxY - WaveComposerConstants.SCREEN_MARGIN,
      accessibleName: StringManager.getInstance().getA11yStrings().common.controls.resetAllStringProperty,
    });
    this.addChild(this.resetAllButton);
    return this.resetAllButton;
  }

  /**
   * Deterministic Tab / screen-reader order through the ScreenView's standard
   * PDOM sections, so assistive technology hears the Play Area / Control Area
   * headings. Reset All always ends the Control Area.
   */
  protected establishPdomOrder(playAreaNodes: Node[], controlAreaNodes: Node[]): void {
    if (!this.resetAllButton) {
      throw new Error("call addResetAllButton before establishPdomOrder");
    }
    this.pdomPlayAreaNode.pdomOrder = playAreaNodes;
    this.pdomControlAreaNode.pdomOrder = [...controlAreaNodes, this.resetAllButton];
  }

  /** Add after content so popups render above everything else. */
  protected addPopupLayer(): void {
    this.addChild(this.popupLayer);
  }

  public override step(_dt: number): void {
    // Display nodes update from the model's frameProcessedEmitter; nothing to do here.
  }
}
