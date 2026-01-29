#!/usr/bin/env python3
"""
Backend API Testing for StudySync Chat App
Tests all API endpoints and WebSocket functionality
"""

import requests
import json
import sys
import time
import asyncio
import websockets
import tempfile
import os
from datetime import datetime
from pathlib import Path

class StudySyncAPITester:
    def __init__(self, base_url="https://temp-study-chat.preview.emergentagent.com"):
        self.base_url = base_url
        self.tests_run = 0
        self.tests_passed = 0
        self.room_code = None
        self.test_results = []

    def log_test(self, name, success, details=""):
        """Log test result"""
        self.tests_run += 1
        if success:
            self.tests_passed += 1
            print(f"✅ {name}")
        else:
            print(f"❌ {name} - {details}")
        
        self.test_results.append({
            "test": name,
            "success": success,
            "details": details,
            "timestamp": datetime.now().isoformat()
        })

    def test_api_root(self):
        """Test API root endpoint"""
        try:
            response = requests.get(f"{self.base_url}/api/", timeout=10)
            success = response.status_code == 200
            details = f"Status: {response.status_code}"
            if success:
                data = response.json()
                details += f", Response: {data}"
            self.log_test("API Root Endpoint", success, details)
            return success
        except Exception as e:
            self.log_test("API Root Endpoint", False, f"Error: {str(e)}")
            return False

    def test_create_room(self):
        """Test room creation"""
        try:
            payload = {"creator_name": "TestUser"}
            response = requests.post(
                f"{self.base_url}/api/rooms/create",
                json=payload,
                headers={'Content-Type': 'application/json'},
                timeout=10
            )
            
            success = response.status_code == 200
            if success:
                data = response.json()
                if 'room_code' in data and len(data['room_code']) == 6:
                    self.room_code = data['room_code']
                    details = f"Room created: {self.room_code}"
                else:
                    success = False
                    details = f"Invalid room code format: {data}"
            else:
                details = f"Status: {response.status_code}, Response: {response.text}"
            
            self.log_test("Create Room", success, details)
            return success
        except Exception as e:
            self.log_test("Create Room", False, f"Error: {str(e)}")
            return False

    def test_room_exists(self):
        """Test room existence check"""
        if not self.room_code:
            self.log_test("Check Room Exists", False, "No room code available")
            return False
        
        try:
            # Test existing room
            response = requests.get(f"{self.base_url}/api/rooms/{self.room_code}/exists", timeout=10)
            success = response.status_code == 200
            
            if success:
                data = response.json()
                if data.get('exists') == True:
                    details = f"Room {self.room_code} exists: {data}"
                else:
                    success = False
                    details = f"Room should exist but API says it doesn't: {data}"
            else:
                details = f"Status: {response.status_code}, Response: {response.text}"
            
            self.log_test("Check Room Exists (Valid)", success, details)
            
            # Test non-existing room
            response = requests.get(f"{self.base_url}/api/rooms/INVALID/exists", timeout=10)
            success2 = response.status_code == 200
            if success2:
                data = response.json()
                success2 = data.get('exists') == False
                details2 = f"Invalid room check: {data}"
            else:
                details2 = f"Status: {response.status_code}"
            
            self.log_test("Check Room Exists (Invalid)", success2, details2)
            return success and success2
            
        except Exception as e:
            self.log_test("Check Room Exists", False, f"Error: {str(e)}")
            return False

    def test_file_upload(self):
        """Test file upload functionality"""
        try:
            # Create a test file
            with tempfile.NamedTemporaryFile(mode='w', suffix='.txt', delete=False) as f:
                f.write("Test file content for StudySync chat")
                temp_file_path = f.name
            
            try:
                with open(temp_file_path, 'rb') as f:
                    files = {'file': ('test.txt', f, 'text/plain')}
                    data = {'room_code': self.room_code or 'TEST123'}
                    
                    response = requests.post(
                        f"{self.base_url}/api/upload",
                        files=files,
                        data=data,
                        timeout=15
                    )
                
                success = response.status_code == 200
                if success:
                    data = response.json()
                    required_fields = ['filename', 'url', 'size']
                    if all(field in data for field in required_fields):
                        details = f"File uploaded: {data['filename']}, URL: {data['url']}"
                        
                        # Test file download
                        file_url = f"{self.base_url}{data['url']}"
                        download_response = requests.get(file_url, timeout=10)
                        if download_response.status_code == 200:
                            details += " (Download verified)"
                        else:
                            details += f" (Download failed: {download_response.status_code})"
                    else:
                        success = False
                        details = f"Missing required fields in response: {data}"
                else:
                    details = f"Status: {response.status_code}, Response: {response.text}"
                
            finally:
                # Clean up temp file
                os.unlink(temp_file_path)
            
            self.log_test("File Upload", success, details)
            return success
            
        except Exception as e:
            self.log_test("File Upload", False, f"Error: {str(e)}")
            return False

    async def test_websocket_connection(self):
        """Test WebSocket connection and basic messaging"""
        if not self.room_code:
            self.log_test("WebSocket Connection", False, "No room code available")
            return False
        
        try:
            # Convert HTTP URL to WebSocket URL
            ws_url = self.base_url.replace('https://', 'wss://').replace('http://', 'ws://')
            ws_endpoint = f"{ws_url}/api/ws/{self.room_code}/TestUser"
            
            print(f"Connecting to WebSocket: {ws_endpoint}")
            
            async with websockets.connect(ws_endpoint, timeout=10) as websocket:
                # Wait for initial messages (user_joined, chat_history)
                try:
                    # Should receive user_joined message
                    message1 = await asyncio.wait_for(websocket.recv(), timeout=5)
                    data1 = json.loads(message1)
                    print(f"Received: {data1}")
                    
                    # Should receive chat_history message
                    message2 = await asyncio.wait_for(websocket.recv(), timeout=5)
                    data2 = json.loads(message2)
                    print(f"Received: {data2}")
                    
                    # Send a test chat message
                    test_message = {
                        "type": "chat_message",
                        "content": "Test message from backend test"
                    }
                    await websocket.send(json.dumps(test_message))
                    
                    # Should receive the message back
                    message3 = await asyncio.wait_for(websocket.recv(), timeout=5)
                    data3 = json.loads(message3)
                    print(f"Received: {data3}")
                    
                    # Verify message structure
                    success = (
                        data1.get('type') == 'user_joined' and
                        data2.get('type') == 'chat_history' and
                        data3.get('type') == 'chat_message' and
                        data3.get('content') == test_message['content']
                    )
                    
                    if success:
                        details = "WebSocket connection, messaging, and message echo working"
                    else:
                        details = f"Unexpected message flow: {[data1, data2, data3]}"
                    
                except asyncio.TimeoutError:
                    success = False
                    details = "Timeout waiting for WebSocket messages"
                
            self.log_test("WebSocket Connection", success, details)
            return success
            
        except Exception as e:
            self.log_test("WebSocket Connection", False, f"Error: {str(e)}")
            return False

    def run_sync_tests(self):
        """Run all synchronous tests"""
        print("🚀 Starting StudySync Backend API Tests")
        print(f"Testing against: {self.base_url}")
        print("-" * 50)
        
        # Test API endpoints
        self.test_api_root()
        self.test_create_room()
        self.test_room_exists()
        self.test_file_upload()
        
        return self.tests_passed, self.tests_run

    async def run_async_tests(self):
        """Run WebSocket tests"""
        await self.test_websocket_connection()

    def print_summary(self):
        """Print test summary"""
        print("\n" + "=" * 50)
        print(f"📊 Test Results: {self.tests_passed}/{self.tests_run} passed")
        
        if self.tests_passed == self.tests_run:
            print("🎉 All tests passed!")
            return True
        else:
            print("❌ Some tests failed")
            failed_tests = [r for r in self.test_results if not r['success']]
            print("\nFailed tests:")
            for test in failed_tests:
                print(f"  - {test['test']}: {test['details']}")
            return False

def main():
    """Main test runner"""
    tester = StudySyncAPITester()
    
    # Run synchronous tests
    passed_sync, total_sync = tester.run_sync_tests()
    
    # Run async tests
    try:
        asyncio.run(tester.run_async_tests())
    except Exception as e:
        print(f"❌ WebSocket test failed: {e}")
    
    # Print summary
    success = tester.print_summary()
    
    # Save results
    results_file = "/app/test_reports/backend_test_results.json"
    with open(results_file, 'w') as f:
        json.dump({
            "timestamp": datetime.now().isoformat(),
            "total_tests": tester.tests_run,
            "passed_tests": tester.tests_passed,
            "success_rate": tester.tests_passed / tester.tests_run if tester.tests_run > 0 else 0,
            "test_results": tester.test_results
        }, f, indent=2)
    
    print(f"\n📄 Results saved to: {results_file}")
    
    return 0 if success else 1

if __name__ == "__main__":
    sys.exit(main())