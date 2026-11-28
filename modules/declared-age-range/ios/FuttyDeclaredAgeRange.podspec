Pod::Spec.new do |s|
  s.name           = 'FuttyDeclaredAgeRange'
  s.version        = '1.0.0'
  s.summary        = 'Futty: Apple Declared Age Range (iOS 26+)'
  s.description    = 'Asks for the person’s age range with Apple’s Declared Age Range, for Futty’s age backup (S7b).'
  s.license        = 'UNLICENSED'
  s.author         = 'Futty'
  s.homepage       = 'https://futty.app'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  # The framework exists only on iOS 26+; weak-linked so older iPhones still start.
  s.weak_frameworks = 'DeclaredAgeRange'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift}"
end
