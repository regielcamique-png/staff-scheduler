# Staffboard weekly schedule

A lightweight, read-only weekly staff schedule published with GitHub Pages.

## Update the schedule

Edit `schedule.json` in the repository. Add or remove people in `staff`, define your attractions in `attractions`, and add one shift entry for each person's working day in `shifts`. Each shift's `location` should match one of the attraction names.

Each staff entry includes a four-digit `staffNumber`. Each shift uses a weekday number (`0` for Monday through `6` for Sunday), 24-hour local times, and a location. Days without a shift are labeled **OFF**:

```json
{ "id": "p01", "staffNumber": "1001", "name": "Avery Patel", "role": "Ride attendant", "color": "violet" }
{ "staffId": "p01", "day": 0, "start": "08:00", "end": "16:00", "location": "Arcade & Prize Zone" }
```

Commit the change to `main`. GitHub Actions republishes the site automatically. The week navigation shows those weekly shifts for any selected week.

## Publish

The `Publish schedule` workflow deploys the site to GitHub Pages on each push to `main`. In the repository's **Settings → Pages**, set the build and deployment source to **GitHub Actions** if it is not already enabled. The site URL will appear in that settings page and in the workflow deployment.

## Privacy

This is a read-only site; schedule data is updated in the repository. GitHub Pages sites are publicly accessible by default, even when the source repository is private. Use placeholder data until you are comfortable sharing the real staff names, shifts, and locations publicly.
