require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'GaanAudio'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.license        = 'MIT'
  s.author         = 'GAAN'
  s.homepage       = 'https://github.com/rumman2004/Gaan-Desktop'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/rumman2004/Gaan-Desktop.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.frameworks = 'AVFoundation', 'AudioToolbox', 'MediaToolbox', 'MediaPlayer', 'Accelerate', 'WebKit', 'ImageIO', 'CoreGraphics', 'UIKit'
  s.source_files = "**/*.{h,m,swift}"
  s.resource_bundles = {
    'GaanAudio' => ['Resources/Gaan-logo.png']
  }
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }
end
