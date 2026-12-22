# GitHub-এ VoterSlip Pro v5.0 রাখার সহজ নিয়ম

আপনাকে কোনো কোড লিখতে হবে না। এই ZIP Extract করে ভিতরের `VoterSlip-Pro-v5.0` ফোল্ডারের সব ফাইল GitHub Repository-তে রাখুন।

## GitHub-এ আপলোড
1. GitHub-এ আপনার `VoterSlip-Pro-v5.0` repository খুলুন।
2. নিশ্চিত করুন repository-তে আগের সোর্সের backup আছে। পুরোনো ফাইল মুছে ফেলার আগে backup নিন।
3. `Add file` → `Upload files` নির্বাচন করুন।
4. এই ফোল্ডারের সব ফাইল ও `.github` ফোল্ডারসহ আপলোড করুন। Hidden `.github` folder অবশ্যই রাখতে হবে।
5. Commit message লিখুন `Add VoterSlip Pro v5.0 CI build` এবং Commit changes চাপুন।

## স্বয়ংক্রিয় Windows Installer
- Repository-এর `Actions` ট্যাব খুলুন।
- `Windows build and test` workflow নির্বাচন করুন।
- Push করার পর workflow নিজে শুরু হবে। চাইলে `Run workflow` চাপুন।
- সফল হলে workflow run-এর `Artifacts` অংশে `VoterSlip-Pro-Windows-Installer` নামে ZIP পাওয়া যাবে; ZIP-এর ভিতরে `.exe` installer থাকবে।

## স্থায়ী Release তৈরি
নতুন release-এর জন্য GitHub repository-তে tag `v5.0.1` তৈরি করে push করুন। Workflow Windows installer build করে GitHub Release-এ EXE সংযুক্ত করবে। পরবর্তী সংস্করণে tag `v5.0.2`, `v5.1.0` ইত্যাদি ব্যবহার করুন।

## নিরাপত্তা
- ভোটারের PDF, ছবি, SQLite database, ব্যক্তিগত তথ্য বা বাস্তব ডেটা GitHub-এ আপলোড করবেন না।
- GitHub password, OTP বা personal access token কাউকে দেবেন না।
- এই workflow-এর `GITHUB_TOKEN` GitHub নিজেই দেয়; আলাদা secret যোগ করার দরকার নেই।
- প্রথম workflow run সফল না হওয়া পর্যন্ত installer-কে পরীক্ষিত ধরে নেবেন না। Actions-এর error log বা screenshot দিলে সমস্যা নির্ণয় করা যাবে।

## গুরুত্বপূর্ণ সীমাবদ্ধতা
এই workflow Windows runner-এ build ও basic source checks চালায়। এটি বাস্তব ভোটার ডেটা দিয়ে correctness, ৫০,০০০ আলাদা ছবির performance, installer signing বা প্রতিটি Windows কম্পিউটারে zero-error operation প্রমাণ করে না। Release দেওয়ার আগে নমুনা ডেটা দিয়ে Import, duplicate detection, geographic/gender filtering এবং PDF output যাচাই করুন।
