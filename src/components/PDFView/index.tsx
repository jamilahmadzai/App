// eslint-disable-next-line no-restricted-imports
import type {CSSProperties} from 'react';
import React, {memo, useCallback, useEffect, useMemo, useState} from 'react';
import {PDFPreviewer} from 'react-fast-pdf';
import type {LayoutChangeEvent} from 'react-native';
import {PixelRatio, StyleSheet, View} from 'react-native';
import {useSharedValue} from 'react-native-reanimated';
import {useAttachmentCarouselPagerActions, useAttachmentCarouselPagerState} from '@components/Attachments/AttachmentCarousel/Pager/AttachmentCarouselPagerContext';
import LoadingIndicator from '@components/LoadingIndicator';
import MultiGestureCanvas from '@components/MultiGestureCanvas';
import PressableWithoutFeedback from '@components/Pressable/PressableWithoutFeedback';
import useLocalize from '@hooks/useLocalize';
import useOnyx from '@hooks/useOnyx';
import usePrevious from '@hooks/usePrevious';
import useResponsiveLayout from '@hooks/useResponsiveLayout';
import useStyleUtils from '@hooks/useStyleUtils';
import useThemeStyles from '@hooks/useThemeStyles';
import useWindowDimensions from '@hooks/useWindowDimensions';
import {isMobile} from '@libs/Browser';
import variables from '@styles/variables';
import {retrieveMaxCanvasArea, retrieveMaxCanvasHeight, retrieveMaxCanvasWidth} from '@userActions/CanvasSize';
import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import type {Dimensions} from '@src/types/utils/Layout';
import PDFPasswordForm from './PDFPasswordForm';
import type {PDFViewProps} from './types';

const LOADING_THUMBNAIL_HEIGHT = 250;
const LOADING_THUMBNAIL_WIDTH = 250;
const PDF_ZOOM_RANGE = {min: 1, max: 6};

function PDFView({onToggleKeyboard, fileName, onPress, isFocused, sourceURL, style, isUsedAsChatAttachment, onLoadError, rotation, onScaleChanged}: PDFViewProps) {
    const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
    const [canvasSize, setCanvasSize] = useState<Dimensions>();
    const styles = useThemeStyles();
    const StyleUtils = useStyleUtils();
    const {windowHeight} = useWindowDimensions();
    const {shouldUseNarrowLayout} = useResponsiveLayout();
    const prevWindowHeight = usePrevious(windowHeight);
    const {translate} = useLocalize();

    const [maxCanvasArea] = useOnyx(ONYXKEYS.MAX_CANVAS_AREA);
    const [maxCanvasHeight] = useOnyx(ONYXKEYS.MAX_CANVAS_HEIGHT);
    const [maxCanvasWidth] = useOnyx(ONYXKEYS.MAX_CANVAS_WIDTH);
    const isPagerScrollingFallback = useSharedValue(false);
    const isScrollEnabledFallback = useSharedValue(false);
    const carouselState = useAttachmentCarouselPagerState();
    const carouselActions = useAttachmentCarouselPagerActions();

    const shouldEnablePDFGestureCanvas = !isUsedAsChatAttachment && shouldUseNarrowLayout && isMobile();
    const isUsedInCarousel = !!carouselState?.pagerRef;
    const isSingleCarouselItem = (carouselState?.pagerItems.length ?? 1) === 1;
    const identifier = sourceURL;
    const foundPage = carouselState?.pagerItems.findIndex((item) => (item.attachmentID ?? item.source) === identifier) ?? 0;
    const page = foundPage === -1 ? 0 : foundPage;
    const activePage = carouselState?.activePage ?? 0;
    const isActive = page === activePage;
    const hasSiblingCarouselItems = isUsedInCarousel && !isSingleCarouselItem;
    const isPageInRange = !hasSiblingCarouselItems || Math.abs(page - activePage) <= 1;
    const isPagerScrolling = carouselState?.isPagerScrolling ?? isPagerScrollingFallback;
    const isScrollEnabled = carouselState?.isScrollEnabled ?? isScrollEnabledFallback;
    const pagerRef = carouselState?.pagerRef;
    const externalGestureHandler = carouselState?.externalGestureHandler;
    const onTap = carouselActions?.onTap;
    const onSwipeDown = carouselActions?.onSwipeDown;
    const onScaleChangedContext = carouselActions?.onScaleChanged;

    const updateCanvasSize = useCallback(
        ({
            nativeEvent: {
                layout: {width, height},
            },
        }: LayoutChangeEvent) => setCanvasSize({width: PixelRatio.roundToNearestPixel(width), height: PixelRatio.roundToNearestPixel(height)}),
        [],
    );

    const scaleChange = useCallback(
        (scale: number) => {
            onScaleChanged?.(scale);
            onScaleChangedContext?.(scale);
        },
        [onScaleChanged, onScaleChangedContext],
    );

    const pdfContentStyle = useMemo(
        () => (canvasSize ? (StyleSheet.flatten([style, StyleUtils.getWidthAndHeightStyle(canvasSize.width, canvasSize.height)]) as CSSProperties) : (style as CSSProperties)),
        [StyleUtils, canvasSize, style],
    );

    /**
     * On small screens notify parent that the keyboard has opened or closed.
     *
     * @param isKBOpen True if keyboard is open
     */
    const toggleKeyboardOnSmallScreens = useCallback(
        (isKBOpen: boolean) => {
            if (!shouldUseNarrowLayout) {
                return;
            }
            setIsKeyboardOpen(isKBOpen);
            onToggleKeyboard?.(isKBOpen);
        },
        [shouldUseNarrowLayout, onToggleKeyboard],
    );

    /**
     * Verify that the canvas limits have been calculated already, if not calculate them and put them in Onyx
     */
    const retrieveCanvasLimits = () => {
        if (!maxCanvasArea) {
            retrieveMaxCanvasArea();
        }

        if (!maxCanvasHeight) {
            retrieveMaxCanvasHeight();
        }

        if (!maxCanvasWidth) {
            retrieveMaxCanvasWidth();
        }
    };

    useEffect(() => {
        retrieveCanvasLimits();
        // This rule needs to be applied so that this effect is executed only when the component is mounted
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        // Use window height changes to toggle the keyboard. To maintain keyboard state
        // on all platforms we also use focus/blur events. So we need to make sure here
        // that we avoid redundant keyboard toggling.
        // Minus 100px is needed to make sure that when the internet connection is
        // disabled in android chrome and a small 'No internet connection' text box appears,
        // we do not take it as a sign to open the keyboard
        if (!isKeyboardOpen && windowHeight < prevWindowHeight - 100) {
            toggleKeyboardOnSmallScreens(true);
        } else if (isKeyboardOpen && windowHeight > prevWindowHeight) {
            toggleKeyboardOnSmallScreens(false);
        }
    }, [isKeyboardOpen, prevWindowHeight, toggleKeyboardOnSmallScreens, windowHeight]);

    const renderPDFView = () => {
        const outerContainerStyle = [styles.w100, styles.h100, styles.justifyContentCenter, styles.alignItemsCenter];

        const pdfPreviewer = (
            <PDFPreviewer
                contentContainerStyle={pdfContentStyle}
                file={sourceURL}
                pageMaxWidth={variables.pdfPageMaxWidth}
                isSmallScreen={shouldUseNarrowLayout}
                maxCanvasWidth={maxCanvasWidth}
                maxCanvasHeight={maxCanvasHeight}
                maxCanvasArea={maxCanvasArea}
                LoadingComponent={
                    <LoadingIndicator
                        style={
                            isUsedAsChatAttachment && [
                                styles.chatItemPDFAttachmentLoading,
                                StyleUtils.getWidthAndHeightStyle(LOADING_THUMBNAIL_WIDTH, LOADING_THUMBNAIL_HEIGHT),
                                styles.pRelative,
                            ]
                        }
                    />
                }
                shouldShowErrorComponent={false}
                onLoadError={onLoadError}
                rotation={rotation}
                renderPasswordForm={({isPasswordInvalid, onSubmit, onPasswordChange}) => (
                    <PDFPasswordForm
                        isFocused={!!isFocused}
                        isPasswordInvalid={isPasswordInvalid}
                        onSubmit={onSubmit}
                        onPasswordUpdated={onPasswordChange}
                    />
                )}
            />
        );

        return (
            <View
                style={outerContainerStyle}
                tabIndex={0}
                onLayout={shouldEnablePDFGestureCanvas ? updateCanvasSize : undefined}
            >
                {shouldEnablePDFGestureCanvas && canvasSize && isPageInRange ? (
                    <MultiGestureCanvas
                        isActive={isActive}
                        canvasSize={canvasSize}
                        contentSize={canvasSize}
                        zoomRange={PDF_ZOOM_RANGE}
                        pagerRef={pagerRef}
                        isUsedInCarousel={isUsedInCarousel}
                        shouldDisableTransformationGestures={isPagerScrolling}
                        isPagerScrollEnabled={isScrollEnabled}
                        onTap={onPress ?? onTap}
                        onScaleChanged={scaleChange}
                        onSwipeDown={onSwipeDown}
                        externalGestureHandler={externalGestureHandler}
                    >
                        <View style={StyleUtils.getWidthAndHeightStyle(canvasSize.width, canvasSize.height)}>{pdfPreviewer}</View>
                    </MultiGestureCanvas>
                ) : (
                    pdfPreviewer
                )}
            </View>
        );
    };

    return onPress && !shouldEnablePDFGestureCanvas ? (
        <PressableWithoutFeedback
            onPress={() => onPress()}
            style={[styles.flex1, styles.flexRow, styles.alignSelfStretch]}
            accessibilityRole={CONST.ROLE.BUTTON}
            // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
            accessibilityLabel={fileName || translate('attachmentView.unknownFilename')}
            sentryLabel={CONST.SENTRY_LABEL.PDF_VIEW.DOCUMENT}
        >
            {renderPDFView()}
        </PressableWithoutFeedback>
    ) : (
        renderPDFView()
    );
}

export default memo(PDFView);
