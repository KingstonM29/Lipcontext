# Measuring your face in Lipcontext

Use **Face calibration** on the live page. Sit still, look into the lens and relax your lips together. Keep camera zoom fixed and disable automatic reframing. Choose **Capture rest pose** and stay still until the progress indicator finishes. The app uses at least 30 frames over 1.8 seconds. The Mac app saves your rest measurements and movement ranges in local app settings. They survive camera stops and relaunches. A different video resolution suspends the saved calibration. Recalibrate if the person, camera or zoom changes, even at the same resolution. A successful new rest capture replaces the old profile, so repeat the movement steps too. **Reset** removes this calibration. The separate card setting, saved phrases and learned words have their own controls.

## Choose your reference

- **Movement only.** Leave both boxes blank. Without a saved card measurement, the calibrated distances are percentages of the distance between eye centers. Before a rest capture the old rough millimeter estimate uses an assumed iris diameter of 11.7 mm.
- **Millimeters.** Use **Calibrate with a card** with a blank 85.6 mm wide reference card. Alternatively enter a known total pupil distance in millimeters. This overrides the card setting for this capture. Pupil centers and eye-corner midpoints differ, so the eye span shown can differ from the entered pupil distance.
- **Distance to camera.** Measure the distance from the lens to your eye plane in centimeters at the resting position and enter it before capture. To check it, move at least 5 cm closer or farther, measure again with a ruler and use **Check distance**. The app compares the median estimate over at least 15 frames and one second with the second measurement. It reports the absolute percentage error without adjusting the baseline. A match at the original distance only checks the calculation.

## Calibrate movement

Select **Calibrate movements** after the rest capture. Open your mouth as in “ah”, round your lips as in “oo”, spread them as in “ee”, then close them. Hold each position for the progress bar. Each step needs 10 or more steady frames spanning at least 650 ms. A turned head, lost tracking or a break longer than 250 ms restarts the current hold. The app pauses phrase detection during capture. You can cancel and keep the prior calibration.

The app uses median opening and widths for each hold. The display classifies shapes using these personal ranges. The live phrase detector then uses 12% of your opening excursion and 17% of your width range, bounded by tracking noise and safety limits. Only geometry is sampled for this calibration. With **Learn from corrections** on, the app can also compare how your lips move during a word. It divides the change in opening by your calibrated opening range and the change in width by the difference between spread and rounded widths. It samples both signals at five points around each word. If the movement calibration or points are missing, it uses the visual encoder alone. Calibration saves no images.

## What the lines mean

The [interpupillary reference](https://pmc.ncbi.nlm.nih.gov/articles/PMC3332314/) and [orofacial anthropometry landmarks](https://pmc.ncbi.nlm.nih.gov/articles/PMC4104960/) inform the guides. These are approximate mappings to the MediaPipe topology. They have not been validated against manually placed anatomical landmarks.

| Display | Landmark indices | Interpretation |
| --- | --- | --- |
| Violet dashed horizontal | 468–473 | Iris centers approximate the interpupillary axis when looking forward |
| Violet dashed vertical | Perpendicular through the midpoint | Reference for lateral movement |
| Blue | 61–291 | Mouth width between left and right corners (cheilion) |
| Gold | 13–14 | Central gap between inner lip edges |
| Gold | 2–0 | Approximate philtrum height from nose base to upper lip border |
| Gold lip border points | 0–17 | Upper to lower vermilion borders, including any opening |
| Coral chin point | 152 | Vertical change in chin position since rest, a proxy for jaw movement |
| Coral side ticks | 129–358, 234–454, 172–397 | Projected widths at the nose, cheeks and jaw |

[MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) supplies 478 points and expression coefficients. Jaw open and mouth pucker are model scores. They do not represent millimeters, probabilities or phonemes.

## Geometry and limits

Following [MediaPipe's weak-perspective convention](https://github.com/google-ai-edge/mediapipe/blob/master/docs/solutions/face_mesh.md?plain=1), convert normalized coordinates to (xW, yH, zW). Depth is relative and inferred from a single image. The midpoint of each pair of eye corners gives the eye centers. Their 3D separation S sets the local unit. The horizontal axis joins those centers. A cross product with the vector from forehead point 10 to their midpoint defines a perpendicular depth axis. A second cross product gives the vertical axis.

Chin drop and lip advance are differences from the median rest pose, projected in that head frame and normalized by S. Positive values mean downward or toward the viewer. Mouth dimensions are straight-line landmark distances. The nose, cheek and jaw widths remain 2D projections. Do not interpret these as clinical measurements.

With measured pupil distance P and projected iris-center span p, millimeters per local unit are P / median(p / S). The saved card scale can supply the same unit directly. Using the [similar-triangles camera model](https://research.google/blog/mediapipe-iris-real-time-iris-tracking-depth-estimation/), distance Z is approximately Z₀ × median(S₀) / S. With both references the estimated focal length in pixels is Z₀ in mm × median(S₀) / millimeters per unit. This one-point scale assumes fixed focal length and no digital zoom. It does not solve full [camera intrinsics or lens distortion](https://docs.opencv.org/4.x/dc/dbb/tutorial_py_calibration.html).

At rest, noise is estimated as 1.4826 times the median absolute deviation. Before the movement pass, six times this noise sets motion thresholds bounded to 0.025–0.055 for opening and 0.045–0.09 for width, in eye-span units. These are engineering settings for detecting phrase boundaries. No improvement in recognition accuracy has been established. The sentence decoder still receives unmarked grayscale mouth crops.
